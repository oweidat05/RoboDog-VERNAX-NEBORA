import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import { createSessionToken, hashSessionToken } from "../src/utils/session-token.js";

const USER = "00000000-0000-4000-8000-000000000001";
const TOKEN_ID = "00000000-0000-4000-8000-000000000002";
const token = createSessionToken();
let state, beforeHash, beforeUserLock, queue, queries, failure, sent;
const clone = structuredClone;
const matches = (row, where) => Object.entries(where).every(([key, value]) => row[key] === value);
function models(get) {
  return {
    user: {
      async findUnique({ where }) { return clone(matches(get().user, where) ? get().user : null); },
      async update({ data }) {
        Object.assign(get().user, data); get().writes++;
        return clone(get().user);
      },
    },
    passwordResetToken: {
      async findUnique({ where }) { return clone(get().tokens.find((row) => matches(row, where)) ?? null); },
      async updateMany({ where, data }) {
        let count = 0;
        for (const row of get().tokens) if (matches(row, where)) { Object.assign(row, data); count++; }
        return { count };
      },
      async deleteMany({ where }) { get().tokens = get().tokens.filter((row) => !matches(row, where)); return { count: 1 }; },
      async create({ data }) { get().tokens.push({ id: TOKEN_ID, usedAt: null, ...data }); return clone(data); },
    },
    review: { async findFirst({ where }) {
      return clone(get().reviews.find((row) => matches(row, where)) ?? null);
    } },
    userDeletionHold: { async create({ data }) { get().holds.push(clone(data)); return clone(data); } },
    authSession: {
      async updateMany({ where, data }) {
        for (const row of get().sessions) if (matches(row, where)) Object.assign(row, data);
        if (failure) throw Error("Injected session write failure");
        return { count: 1 };
      },
    },
  };
}
const prisma = new Proxy({}, {
  get(_target, key) {
    if (key !== "$transaction") return models(() => state)[key];
    return async (callback) => {
      const previous = queue; let release;
      queue = new Promise((resolve) => { release = resolve; });
      await previous;
      let working;
      try {
        const result = await callback({
          ...models(() => working ?? state),
          async $queryRaw(parts) {
            const sql = parts.join("?"); queries.push(sql);
            if (!working) { await beforeUserLock?.(); working = clone(state); }
            return [];
          },
        });
        state = working; return result;
      } finally { release(); }
    };
  },
});
mock.module(new URL("../src/config/database.js", import.meta.url), { namedExports: { prisma } });
mock.module(new URL("../src/utils/password.js", import.meta.url), { namedExports: {
  async hashPassword(password) { await beforeHash?.(); return "synthetic:" + password; },
  async verifyPassword() { return false; }, generateTemporaryPassword() { return "SyntheticPassword123!"; },
} });
mock.module(new URL("../src/utils/email.js", import.meta.url), { namedExports: {
  buildPasswordResetUrl(value) { return "http://example.test/reset?token=" + value; },
  async sendPasswordResetEmail(value) { sent.push(value); return { delivery: "mock" }; },
} });
mock.module(new URL("../src/services/audit.service.js", import.meta.url), { namedExports: {
  async writeAuditLog() {},
} });
const { completePasswordReset, requestPasswordReset, deleteUser, resetUserPassword } = await import("../src/services/auth.service.js");
const payload = () => ({ token, newPassword: "ReplacementPassword123!", confirmPassword: "ReplacementPassword123!" });
beforeEach(() => {
  state = {
    user: { id: USER, username: "fixture", email: "fixture@example.test", displayName: "Fixture",
      role: "ADMIN", isActive: true, deletedAt: null, passwordHash: "original", mustChangePassword: true },
    tokens: [{ id: TOKEN_ID, userId: USER, tokenHash: hashSessionToken(token), usedAt: null, expiresAt: new Date(Date.now() + 60_000) },
      { id: "sibling", userId: USER, tokenHash: "other", usedAt: null, expiresAt: new Date(Date.now() + 60_000) }],
    sessions: [{ id: "session", userId: USER, revokedAt: null }], writes: 0, holds: [], reviews: [],
  };
  beforeHash = null; beforeUserLock = null; queue = Promise.resolve(); queries = []; sent = []; failure = false;
});

test("reset consumes the link once, revokes siblings and sessions, and preserves the public response", async () => {
  const result = await completePasswordReset(payload());
  assert.equal(result.user.id, USER); assert.equal(result.user.email, "fixture@example.test");
  assert.equal(result.user.mustChangePassword, false); assert.equal(typeof result.message, "string");
  assert.equal(Object.hasOwn(result, "sessionToken"), false);
  assert.ok(state.tokens.every((row) => row.usedAt instanceof Date));
  assert.ok(state.sessions[0].revokedAt instanceof Date);
  assert.match(queries[0], /"users"/); assert.match(queries[1], /"password_reset_tokens"/);
  const after = clone(state);
  await assert.rejects(completePasswordReset(payload()), { status: 400 });
  assert.deepEqual(state, after);
});
test("two resets with one bearer link have exactly one committed winner", async () => {
  const results = await Promise.allSettled([completePasswordReset(payload()), completePasswordReset(payload())]);
  assert.equal(results.filter((row) => row.status === "fulfilled").length, 1);
  assert.equal(results.filter((row) => row.status === "rejected" && row.reason.status === 400).length, 1);
  assert.equal(state.writes, 1);
});
for (const point of ["hashing", "lock wait"]) {
  for (const change of ["expiry", "disabled", "deleted"]) {
    test(`reset rejects ${change} during ${point} before mutating data`, async () => {
      const mutate = () => {
        if (change === "expiry") state.tokens[0].expiresAt = new Date(Date.now() - 1);
        if (change === "disabled") state.user.isActive = false;
        if (change === "deleted") state.user.deletedAt = new Date();
      };
      if (point === "hashing") beforeHash = mutate; else beforeUserLock = mutate;
      await assert.rejects(completePasswordReset(payload()), { status: 400 });
      assert.equal(state.user.passwordHash, "original"); assert.equal(state.writes, 0);
      assert.ok(state.tokens.every((row) => row.usedAt === null)); assert.equal(state.sessions[0].revokedAt, null);
    });
  }
}
test("a failure revoking sessions rolls back password and token consumption", async () => {
  failure = true; const before = clone(state);
  await assert.rejects(completePasswordReset(payload()), /Injected session write failure/);
  assert.deepEqual(state, before);
});
test("invalid reset payloads reject without database mutations", async () => {
  for (const body of [null, {}, [], { ...payload(), token: "invalid" },
    { ...payload(), newPassword: "short", confirmPassword: "short" }, { ...payload(), confirmPassword: "mismatch" }]) {
    await assert.rejects(completePasswordReset(body), { status: 400 });
  }
  assert.equal(state.writes, 0); assert.deepEqual(queries, []);
});
test("forgot responses do not reveal missing, disabled or deleted accounts and never send to them", async () => {
  const expected = await requestPasswordReset({ email: "missing@example.test" });
  for (const body of [null, {}, { email: "bad" }]) assert.deepEqual(await requestPasswordReset(body), expected);
  state.user.isActive = false;
  assert.deepEqual(await requestPasswordReset({ email: state.user.email }), expected);
  state.user.isActive = true; state.user.deletedAt = new Date();
  assert.deepEqual(await requestPasswordReset({ email: state.user.email }), expected);
  assert.deepEqual(sent, []);
});
test("forgot requests invalidate older links under the user lock before delivering a new one", async () => {
  const result = await requestPasswordReset({ email: "  FIXTURE@EXAMPLE.TEST " });
  assert.equal(typeof result.message, "string"); assert.equal(sent.length, 1);
  assert.ok(state.tokens.slice(0, 2).every((row) => row.usedAt instanceof Date));
  assert.equal(state.tokens[2].usedAt, null); assert.equal(state.tokens[2].userId, USER);
  assert.match(queries[0], /"users"/);
});
test("delete self-protection uses canonical UUID identity even with mixed casing", async () => {
  const id = "ab12cdef-1234-4abc-8def-0123abcdef45";
  await assert.rejects(deleteUser(id.toUpperCase(), id), { code: "SELF_DELETE_NOT_ALLOWED", status: 400 });
  assert.deepEqual(queries, []);
});


test("administrative password reset invalidates existing bearer links with its session revocation", async () => {
  const result = await resetUserPassword(USER, "00000000-0000-4000-8000-000000000099");
  assert.equal(result.user.id, USER); assert.equal(result.user.mustChangePassword, true);
  assert.ok(state.tokens.every((row) => row.usedAt instanceof Date));
  assert.ok(state.sessions[0].revokedAt instanceof Date);
});
test("soft deletion disables access, frees email and username, and retains a bounded hold without deleting history", async () => {
  const result = await deleteUser(USER, "00000000-0000-4000-8000-000000000099");
  assert.equal(state.user.id, USER); assert.equal(state.user.isActive, false);
  assert.equal(state.user.email, null); assert.match(state.user.username, /^d\.[0-9a-f]{32}$/);
  assert.ok(state.user.deletedAt instanceof Date); assert.equal(state.tokens.length, 0);
  assert.ok(state.sessions[0].revokedAt instanceof Date); assert.equal(state.holds.length, 1);
  assert.equal(state.holds[0].originalUserId, USER);
  assert.equal(state.holds[0].originalUsername, "fixture");
  assert.equal(state.holds[0].purgeAt - state.holds[0].deletedAt, 3 * 24 * 60 * 60 * 1000);
  assert.equal(result.message, "User deleted. Account residue becomes eligible for cleanup after 3 days and is processed on backend startup; review and audit history is retained.");
});
test("deletion cannot leave a tombstone behind if session revocation fails", async () => {
  failure = true; const before = clone(state);
  await assert.rejects(deleteUser(USER, "00000000-0000-4000-8000-000000000099"), /Injected session write failure/);
  assert.deepEqual(state, before);
});


test("deleting a user with an unfinished alert review returns 409 without modifying access or history", async () => {
  state.reviews.push({ id: "open-review", reviewerId: USER, completedAt: null });
  const before = clone(state);
  await assert.rejects(deleteUser(USER, "00000000-0000-4000-8000-000000000099"), {
    status: 409, code: "USER_HAS_OPEN_REVIEWS",
  });
  assert.deepEqual(state, before);
});
test("completed alert review history survives user soft deletion", async () => {
  state.reviews.push({ id: "completed-review", reviewerId: USER, completedAt: new Date(), notes: "Retained evidence" });
  const history = clone(state.reviews);
  await deleteUser(USER, "00000000-0000-4000-8000-000000000099");
  assert.deepEqual(state.reviews, history);
  assert.equal(state.user.isActive, false); assert.ok(state.user.deletedAt instanceof Date);
});


test("deletion controller tells ROOT to finish open reviews with a stable 409 response", async () => {
  const { deleteUser: controller } = await import("../src/controllers/auth.controller.js");
  state.reviews.push({ id: "open-review", reviewerId: USER, completedAt: null });
  const before = clone(state);
  const response = { status(value) { this.statusCode = value; return this; }, json(value) { this.body = value; return this; } };
  await controller({ params: { id: USER }, auth: { user: { id: "00000000-0000-4000-8000-000000000099" } } }, response,
    (error) => { throw error; });
  assert.equal(response.statusCode, 409);
  assert.deepEqual(response.body, { error: { code: "USER_HAS_OPEN_REVIEWS",
    message: "Complete this user's open alert reviews before deleting the account." } });
  assert.deepEqual(state, before);
});
