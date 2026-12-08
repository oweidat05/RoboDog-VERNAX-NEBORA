import assert from "node:assert/strict";
import { test, mock } from "node:test";

process.env.FRONTEND_ORIGIN = "http://127.0.0.1:5500";
let parsedCalls = 0;
mock.module(new URL("../src/middleware/auth.middleware.js", import.meta.url), { namedExports: {
  optionalAuth: (_request, _response, next) => next(),
  requireAuth: (request, response, next) => {
    const role = request.get("X-Test-Role");
    if (!role) return response.status(401).json({ error: { code: "UNAUTHORIZED" } });
    request.auth = { user: { role, mustChangePassword: request.get("X-Test-Temporary") === "yes" } };
    return next();
  },
  requirePasswordChangeCompleted: (request, response, next) => request.auth.user.mustChangePassword
    ? response.status(403).json({ error: { code: "PASSWORD_CHANGE_REQUIRED" } }) : next(),
} });
mock.module(new URL("../src/config/database.js", import.meta.url), { namedExports: { prisma: {} } });
mock.module(new URL("../src/controllers/snapshot.controller.js", import.meta.url), { namedExports: {
  createRobotDetectionSnapshot: (request, response) => {
    parsedCalls++; return response.status(200).json({ parsed: request.body?.dataBase64?.length ?? 0 });
  },
  getRobotAlertSnapshot: (_request, response) => response.status(200).end(),
} });
const { app } = await import("../src/app.js");

test("snapshot HTTP parsing follows authentication guards while other routes retain 100 KiB", async () => {
  const log = mock.method(console, "error", () => {});
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const path = "/api/robots/00000000-0000-4000-8000-000000000001/detections/00000000-0000-4000-8000-000000000002/snapshot";
  const post = (url, body, role, temporary) => fetch(`${base}${url}`, { method: "POST", body,
    headers: { "Content-Type": "application/json", ...(role ? { "X-Test-Role": role } : {}),
      ...(temporary ? { "X-Test-Temporary": "yes" } : {}) } });
  try {
    for (const body of ['{"invalid":', JSON.stringify({ dataBase64: "x".repeat(3 * 1024 * 1024) })]) {
      assert.equal((await post(path, body)).status, 401);
      assert.equal((await post(path, body, "viewer")).status, 403);
      assert.equal((await post(path, body, "admin", true)).status, 403);
    }
    assert.equal(parsedCalls, 0);
    assert.equal((await post(path, '{"invalid":', "admin")).status, 400);
    assert.equal((await post(path, JSON.stringify({ dataBase64: "x".repeat(3 * 1024 * 1024) }), "admin")).status, 413);
    const supported = JSON.stringify({ dataBase64: "x".repeat(150 * 1024) });
    for (const url of [path, `${path}/`, path.toUpperCase()]) {
      const response = await post(url, supported, "admin");
      assert.equal(response.status, 200); assert.equal((await response.json()).parsed, 150 * 1024);
    }
    assert.equal((await post(path.replace(/\/[^/]+\/snapshot$/, ""), supported, "admin")).status, 413);
    assert.equal((await post(`${path}/extra`, supported, "admin")).status, 413);
    assert.equal(parsedCalls, 3);
  } finally {
    server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); log.mock.restore();
  }
});
