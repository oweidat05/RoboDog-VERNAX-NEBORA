import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { inspect } from "node:util";

process.env.FRONTEND_ORIGIN = "http://127.0.0.1:5500";
mock.module(new URL("../src/config/database.js", import.meta.url), {
  namedExports: { prisma: {} },
});
mock.module(new URL("../src/middleware/auth.middleware.js", import.meta.url), {
  namedExports: {
    optionalAuth(_request, _response, next) { next(); },
    requireAuth(request, _response, next) {
      request.auth = { user: { role: "admin" } };
      next();
    },
    requirePasswordChangeCompleted(_request, _response, next) { next(); },
  },
});
const { app } = await import("../src/app.js");
const { authRouter } = await import("../src/routes/auth.routes.js");

test("application errors keep request data out of responses and logs", async (t) => {
  const marker = "SYNTHETIC_SENSITIVE_MARKER";
  const messages = t.mock.method(console, "error", () => {});
  authRouter.get("/phase3-partial", (_request, response, next) => {
    response.write("started");
    setTimeout(() => next(Object.assign(new Error(marker), { body: marker })), 20);
  });

  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });
  const origin = "http://127.0.0.1:" + server.address().port;
  const login = "/api/auth/login";
  const uuid = "00000000-0000-4000-8000-000000000001";
  const upload = "/api/robots/" + uuid + "/detections/" + uuid + "/snapshot";
  const cases = [
    [login, '{"password":"' + marker + '",', 400],
    [login, JSON.stringify({ password: { marker } }), 400],
    [login, JSON.stringify({ password: marker.repeat(5000) }), 413],
    [upload, '{"dataBase64":"' + marker + '",', 400],
    ["/api/robots/" + uuid + "/slam/maps", '{"map":"' + marker + '",', 400],
  ];

  for (const [path, body, status] of cases) {
    const response = await fetch(origin + path + "?probe=" + marker, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: "fixture=" + marker,
        Authorization: "Bearer " + marker,
      },
      body,
    });
    assert.equal(response.status, status);
    assert.deepEqual(await response.json(), {
      error: { code: "REQUEST_ERROR", message: "The request could not be processed." },
    });
  }

  const partial = await fetch(origin + "/api/auth/phase3-partial");
  assert.equal(partial.status, 200);
  await assert.rejects(partial.text());
  assert.equal((await fetch(origin + "/api/health")).status, 200);

  const logs = messages.mock.calls.map(({ arguments: args }) => args);
  assert.equal(inspect(logs, { depth: null }).includes(marker), false, "request content reached error logs");
  const applicationLogs = logs.filter(([event]) => event === "Unhandled application error:");
  assert.equal(applicationLogs.length, cases.length + 1);
  assert.deepEqual(applicationLogs.map(([, details]) => details.status), [400, 400, 413, 400, 400, 500]);
  assert.equal(applicationLogs.at(-1)[1].responseStarted, true);
});
