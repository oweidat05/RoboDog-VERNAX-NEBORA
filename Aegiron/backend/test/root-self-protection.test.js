import assert from "node:assert/strict";
import { mock, test } from "node:test";

process.env.FRONTEND_ORIGIN = "http://127.0.0.1:5500";
const actorId = "ab12cdef-1234-4abc-8def-0123abcdef45";
const otherId = "cd34abcd-1234-4abc-8def-0123abcdef45";
const users = new Map([actorId, otherId].map((id) => [id, {
  id, role: "ROOT", username: id === actorId ? "actor" : "other",
  displayName: "Synthetic user", isActive: true, mustChangePassword: false,
}]));
const writes = [];
const tx = {
  async $queryRaw() { return []; },
  passwordResetToken: { async updateMany() { return { count: 0 }; } },
  user: {
    async findUnique({ where }) { return users.get(where.id.toLowerCase()) ?? null; },
    async update({ where, data }) {
      writes.push(where.id);
      return { ...users.get(where.id.toLowerCase()), ...data };
    },
  },
  authSession: { async updateMany() { return { count: 0 }; } },
};
mock.module(new URL("../src/config/database.js", import.meta.url), {
  namedExports: { prisma: { $transaction: (callback) => callback(tx) } },
});
mock.module(new URL("../src/middleware/auth.middleware.js", import.meta.url), {
  namedExports: {
    optionalAuth(_request, _response, next) { next(); },
    requireAuth(request, _response, next) {
      request.auth = { user: { id: actorId, role: request.get("X-Fixture-Role") } };
      next();
    },
    requirePasswordChangeCompleted(_request, _response, next) { next(); },
  },
});
const { app } = await import("../src/app.js");

test("ROOT self-protection recognizes UUID casing while preserving account-management authorization", async (t) => {
  t.mock.method(console, "error", () => {});
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  const base = "http://127.0.0.1:" + server.address().port + "/api/auth/users/";
  const request = (id, operation, role = "root") => fetch(base + id + "/" + operation, {
    method: operation === "status" ? "PATCH" : "POST",
    headers: { "X-Fixture-Role": role, "Content-Type": "application/json" },
    ...(operation === "status" ? { body: JSON.stringify({ isActive: false }) } : {}),
  });

  for (const [operation, expectedCode] of [
    ["status", "SELF_DISABLE_NOT_ALLOWED"],
    ["reset-password", "SELF_RESET_NOT_ALLOWED"],
  ]) {
    for (const id of [actorId, actorId.toUpperCase(), "aB12CDef-1234-4Abc-8deF-0123abCDef45"]) {
      const response = await request(id, operation);
      assert.equal(response.status, 400, operation + " " + id);
      assert.equal((await response.json()).error.code, expectedCode);
    }
    assert.equal((await request("invalid", operation)).status, 400);
    assert.equal((await request(otherId, operation, "admin")).status, 403);
  }
  assert.deepEqual(writes, []);

  for (const operation of ["status", "reset-password"]) {
    const response = await request(otherId.toUpperCase(), operation);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).user.id, otherId);
  }
  assert.deepEqual(writes, [otherId, otherId]);
});
