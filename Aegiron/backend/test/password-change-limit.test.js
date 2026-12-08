import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mock, test } from "node:test";
import express from "express";

let controllerCalls = 0;
const users = new Map();
const sessions = new Map();
function reply(_request, response) { response.status(200).json({ ok: true }); }
mock.module(new URL("../src/controllers/auth.controller.js", import.meta.url), {
  namedExports: {
    login: reply, logout: reply, getCurrentUser: reply, getUsers: reply,
    createUser: reply, resetUserPassword: reply, updateUserStatus: reply,
    deleteUser: reply, forgotPassword: reply, resetPasswordWithToken: reply,
    changePassword(request, response) {
      controllerCalls++;
      response.status(request.body?.valid ? 200 : 400).json({ ok: !!request.body?.valid });
    },
  },
});
mock.module(new URL("../src/middleware/auth.middleware.js", import.meta.url), {
  namedExports: {
    requireAuth(request, response, next) {
      const userId = sessions.get(request.get("X-Fixture-Session"));
      const user = users.get(userId);
      if (!user?.isActive) return response.status(401).json({ error: { code: "UNAUTHORIZED" } });
      request.auth = { user, sessionId: request.get("X-Fixture-Session") };
      next();
    },
    requirePasswordChangeCompleted(_request, _response, next) { next(); },
  },
});
const { authRouter } = await import("../src/routes/auth.routes.js");

function account() {
  const id = randomUUID(), token = randomUUID();
  users.set(id, { id, role: "root", isActive: true, mustChangePassword: true });
  sessions.set(token, id);
  return { id, token };
}
async function server(t) {
  const app = express(); app.use(express.json()); app.use("/api/auth", authRouter);
  const listener = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => listener.once("listening", resolve));
  t.after(() => new Promise((resolve) => { listener.closeAllConnections(); listener.close(resolve); }));
  const base = `http://127.0.0.1:${listener.address().port}/api/auth`;
  return (token, path = "/change-password", valid = false, method = "POST") => fetch(base + path, {
    method, headers: { "X-Fixture-Session": token, "Content-Type": "application/json" },
    ...(method === "GET" ? {} : { body: JSON.stringify({ valid, userId: "ignored-body-id" }) }),
  });
}

test("password change admits five account attempts, throttles the sixth before verification, and recovers", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const request = await server(t), user = account();
  const before = controllerCalls;
  for (let i = 0; i < 5; i++) assert.equal((await request(user.token)).status, 400);
  const blocked = await request(user.token, "/change-password", true);
  assert.equal(blocked.status, 429);
  assert.equal((await blocked.json()).error.code, "TOO_MANY_PASSWORD_CHANGE_ATTEMPTS");
  assert.ok(Number(blocked.headers.get("retry-after")) > 0);
  assert.equal(controllerCalls - before, 5);
  t.mock.timers.tick(15 * 60 * 1000 + 1);
  assert.equal((await request(user.token, "/change-password", true)).status, 200);
});

test("concurrent requests from several sessions share one authenticated-account budget", async (t) => {
  const request = await server(t), user = account();
  const otherSession = randomUUID(); sessions.set(otherSession, user.id);
  const before = controllerCalls;
  const results = await Promise.all(Array.from({ length: 9 }, (_, i) => request(i % 2 ? otherSession : user.token)));
  assert.equal(results.filter((result) => result.status === 400).length, 5);
  assert.equal(results.filter((result) => result.status === 429).length, 4);
  assert.equal(controllerCalls - before, 5);
  const other = account();
  assert.equal((await request(other.token, "/change-password", true)).status, 200);
});

test("successful and malformed attempts are not refunded and other session workflows remain usable", async (t) => {
  const request = await server(t), user = account();
  for (let i = 0; i < 5; i++) assert.equal((await request(user.token, "/change-password", true)).status, 200);
  assert.equal((await request(user.token)).status, 429);
  assert.equal((await request(user.token, "/me", false, "GET")).status, 200);
  assert.equal((await request(user.token, "/logout")).status, 200);
  assert.equal((await request(user.token, `/users/${randomUUID()}/reset-password`)).status, 200);
  assert.equal((await request(user.token)).status, 429, "other workflows cannot reset the budget");
});

test("unauthenticated and disabled sessions do not consume another account's quota", async (t) => {
  const request = await server(t), user = account();
  const before = controllerCalls;
  for (let i = 0; i < 7; i++) assert.equal((await request("expired")).status, 401);
  users.get(user.id).isActive = false;
  assert.equal((await request(user.token)).status, 401);
  users.get(user.id).isActive = true;
  for (let i = 0; i < 5; i++) assert.equal((await request(user.token)).status, 400);
  assert.equal(controllerCalls - before, 5);
});
