
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { inspect } from "node:util";
import { gzipSync } from "node:zlib";
import { mock, test } from "node:test";

const require = createRequire(import.meta.url);
process.env.FRONTEND_ORIGIN = "http://127.0.0.1:5500";
mock.module(new URL("../src/config/database.js", import.meta.url), {
  namedExports: { prisma: {} },
});
mock.module(new URL("../src/middleware/auth.middleware.js", import.meta.url), {
  namedExports: {
    optionalAuth(_request, _response, next) { next(); },
    requireAuth(request, response, next) {
      const role = request.get("X-Fixture-Role");
      if (!role) return response.status(401).json({ error: { code: "UNAUTHORIZED" } });
      request.auth = { user: { role, mustChangePassword: request.get("X-Fixture-Temporary") === "yes" } };
      next();
    },
    requirePasswordChangeCompleted(request, response, next) {
      if (request.auth.user.mustChangePassword) {
        return response.status(403).json({ error: { code: "PASSWORD_CHANGE_REQUIRED" } });
      }
      next();
    },
  },
});
const parsed = (request, response) => response.status(200).json({ parsed: request.body?.value?.length ?? 0 });
const unused = (_request, response) => response.status(200).end();
mock.module(new URL("../src/controllers/auth.controller.js", import.meta.url), {
  namedExports: {
    forgotPassword: unused, resetPasswordWithToken: unused, deleteUser: unused,
    login(request, response) {
      if (request.body?.username === "rejected") {
        return response.status(401).json({ error: { code: "UNAUTHORIZED" } });
      }
      return parsed(request, response);
    },
    changePassword: unused, createUser: unused, getCurrentUser: unused, getUsers: unused,
    logout: unused, resetUserPassword: unused, updateUserStatus: unused,
  },
});
mock.module(new URL("../src/controllers/snapshot.controller.js", import.meta.url), {
  namedExports: { createRobotDetectionSnapshot: parsed, getRobotAlertSnapshot: unused },
});
mock.module(new URL("../src/controllers/slam-map.controller.js", import.meta.url), {
  namedExports: { createRobotSlamMap: parsed, getLatestRobotSlamMap: unused },
});
const { app } = await import("../src/app.js");

async function listener(t) {
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });
  return "http://127.0.0.1:" + server.address().port;
}

test("security dependencies resolve to the compatible patched releases", () => {
  const minimums = {
    "body-parser": "2.4.0", "proxy-addr": "2.0.8", "ip-address": "10.7.4",
    "fast-uri": "3.1.9", qs: "6.16.1",
  };
  for (const [name, minimum] of Object.entries(minimums)) {
    const actual = require(name + "/package.json").version.split(".").map(Number);
    const expected = minimum.split(".").map(Number);
    const firstDifference = actual.findIndex((value, index) => value !== expected[index]);
    assert.equal(firstDifference < 0 || actual[firstDifference] > expected[firstDifference], true, name);
    assert.equal(actual[0], expected[0], name + " stays on the existing major");
  }
});

test("all actual JSON parsers preserve gzip, payload limits, authorization order and safe logging", async (t) => {
  const messages = t.mock.method(console, "error", () => {});
  const base = await listener(t);
  const marker = "SYNTHETIC_PHASE4_PARSER_MARKER";
  const robot = "/api/robots/00000000-0000-4000-8000-000000000001";
  const paths = [
    { path: "/api/auth/login", limit: 100 * 1024, size: 1024, upload: false },
    { path: robot + "/slam/maps", limit: 2 * 1024 * 1024, size: 150 * 1024, upload: true },
    { path: robot + "/detections/00000000-0000-4000-8000-000000000002/snapshot",
      limit: 3 * 1024 * 1024, size: 150 * 1024, upload: true },
  ];
  const post = (path, body, { gzip = false, role = "admin", temporary = false } = {}) =>
    fetch(base + path + "?probe=" + marker, {
      method: "POST", body,
      headers: {
        "Content-Type": "application/json",
        Cookie: "fixture=" + marker,
        Authorization: "Bearer " + marker,
        ...(gzip ? { "Content-Encoding": "gzip" } : {}),
        ...(role ? { "X-Fixture-Role": role } : {}),
        ...(temporary ? { "X-Fixture-Temporary": "yes" } : {}),
      },
    });
  const expectError = async (response, status) => {
    assert.equal(response.status, status);
    assert.deepEqual(await response.json(), {
      error: { code: "REQUEST_ERROR", message: "The request could not be processed." },
    });
  };

  for (const target of paths) {
    const valid = JSON.stringify({ value: "x".repeat(target.size) });
    for (const gzip of [false, true]) {
      const response = await post(target.path, gzip ? gzipSync(valid) : valid, { gzip });
      assert.equal(response.status, 200);
      assert.equal((await response.json()).parsed, target.size);
    }
    for (const gzip of [false, true]) {
      const malformed = '{"value":"' + marker + '",';
      await expectError(await post(target.path, gzip ? gzipSync(malformed) : malformed, { gzip }), 400);
      const oversized = JSON.stringify({ value: "x".repeat(target.limit + 1024) });
      await expectError(await post(target.path, gzip ? gzipSync(oversized) : oversized, { gzip }), 413);
    }
    await expectError(await post(target.path, Buffer.from(marker), { gzip: true }), 400);

    if (target.upload) {
      for (const body of ['{"value":', JSON.stringify({ value: "x".repeat(target.limit + 1024) })]) {
        assert.equal((await post(target.path, body, { role: null })).status, 401);
        assert.equal((await post(target.path, body, { role: "viewer" })).status, 403);
        assert.equal((await post(target.path, body, { temporary: true })).status, 403);
      }
    }
  }

  assert.equal(inspect(messages.mock.calls, { depth: null }).includes(marker), false);
  assert.equal((await fetch(base + "/api/health")).status, 200);
});

test("patched URL and IP dependencies retain legitimate parsing behavior", () => {
  const qs = require("qs");
  const proxyaddr = require("proxy-addr");
  const { Address6 } = require("ip-address");
  const uri = require("fast-uri");
  assert.deepEqual(qs.parse("page=2&pageSize=25&snapshot=a%2Fb%2Bc%3D"), {
    page: "2", pageSize: "25", snapshot: "a/b+c=",
  });
  assert.equal(qs.stringify({ values: ["a", "b"] }, { arrayFormat: "comma" }), "values=a%2Cb");
  for (const value of [{ toString: "fixture" }, Object.create(null)]) {
    assert.doesNotThrow(() => qs.stringify({ values: [value] }, { arrayFormat: "comma" }));
  }
  assert.equal(new Address6("2001:db8::1").correctForm(), "2001:db8::1");
  const request = { socket: { remoteAddress: "127.0.0.1" }, headers: { "x-forwarded-for": "198.51.100.10" } };
  assert.equal(proxyaddr(request, () => false), "127.0.0.1");
  assert.equal(proxyaddr.compile("10.0.0.0/8")("10.1.2.3", 0), true);
  assert.equal(proxyaddr.compile("::ffff:10.0.0.0/8")("198.51.100.10", 0), false);
  assert.equal(uri.resolve("https://example.invalid/base/", "../map?id=1"), "https://example.invalid/map?id=1");
  assert.notEqual(uri.parse("%6Aavascript:fixture").scheme, "javascript");
});

test("untrusted forwarded IPs cannot bypass the existing login request limit", async (t) => {
  t.mock.method(console, "error", () => {});
  const base = await listener(t);
  assert.equal(app.get("trust proxy"), false);
  for (let index = 0; index < 11; index++) {
    const response = await fetch(base + "/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Forwarded-For": "198.51.100." + (index + 1) },
      body: JSON.stringify({ username: "rejected", password: "synthetic-password" }),
    });
    assert.equal(response.status, index < 10 ? 401 : 429);
    if (index === 10) assert.equal((await response.json()).error.code, "TOO_MANY_LOGIN_ATTEMPTS");
  }
});
