import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { createSessionToken, hashSessionToken } from "../src/utils/session-token.js";

const USER_ID = "00000000-0000-4000-8000-000000000001";
const OTHER_USER_ID = "00000000-0000-4000-8000-000000000002";
const SESSION_ID = "00000000-0000-4000-8000-000000000101";
const OTHER_SESSION_ID = "00000000-0000-4000-8000-000000000102";
const REVOKED_SESSION_ID = "00000000-0000-4000-8000-000000000103";
const UNRELATED_SESSION_ID = "00000000-0000-4000-8000-000000000104";
const CURRENT_PASSWORD = "CurrentPassword123!";
const NEW_PASSWORD = "ReplacementPassword123!";
const SECOND_PASSWORD = "SecondReplacement123!";
const TEMPORARY_PASSWORD = "TemporaryPassword123!";
const COOKIE_NAME = "aegiron_session";
const currentToken = createSessionToken();
const otherToken = createSessionToken();
const unrelatedToken = createSessionToken();
const revokedToken = createSessionToken();
const syntheticHash = (password) => `test-only-hash:${password}`;
let beforeHash = null;
let fixture;

function matches(row, where = {}) {
  return Object.entries(where).every(([field, expected]) => {
    if (expected && typeof expected === "object" && !(expected instanceof Date)) {
      if (Object.hasOwn(expected, "not")) return row[field] !== expected.not;
      if (Object.hasOwn(expected, "in")) return expected.in.includes(row[field]);
    }
    return row[field] === expected;
  });
}

// This fixture proves application sequencing and rollback, not PostgreSQL locks.
// Transactions own detached copies, serialize at a mutex, and publish only on success.
function createDatabase({ mustChangePassword = true } = {}) {
  const expiresAt = new Date(Math.floor(Date.now() / 1000) * 1000 + 120_000);
  const previousRevocation = new Date(Date.now() - 60_000);
  let state = {
    users: new Map([
      [USER_ID, {
        id: USER_ID,
        username: "admin",
        displayName: "Fixture Administrator",
        role: "ADMIN",
        isActive: true,
        mustChangePassword,
        passwordHash: syntheticHash(CURRENT_PASSWORD),
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: null,
        createdAt: new Date(0),
        updatedAt: new Date(0),
      }],
      [OTHER_USER_ID, {
        id: OTHER_USER_ID,
        username: "other",
        displayName: "Unrelated User",
        role: "ROOT",
        isActive: true,
        mustChangePassword: false,
        passwordHash: syntheticHash("UnrelatedPassword123!"),
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: null,
        createdAt: new Date(0),
        updatedAt: new Date(0),
      }],
    ]),
    sessions: new Map([
      [SESSION_ID, {
        id: SESSION_ID,
        userId: USER_ID,
        tokenHash: hashSessionToken(currentToken),
        expiresAt,
        revokedAt: null,
      }],
      [OTHER_SESSION_ID, {
        id: OTHER_SESSION_ID,
        userId: USER_ID,
        tokenHash: hashSessionToken(otherToken),
        expiresAt,
        revokedAt: null,
      }],
      [REVOKED_SESSION_ID, {
        id: REVOKED_SESSION_ID,
        userId: USER_ID,
        tokenHash: hashSessionToken(revokedToken),
        expiresAt,
        revokedAt: previousRevocation,
      }],
      [UNRELATED_SESSION_ID, {
        id: UNRELATED_SESSION_ID,
        userId: OTHER_USER_ID,
        tokenHash: hashSessionToken(unrelatedToken),
        expiresAt,
        revokedAt: null,
      }],
    ]),
  };
  let transactionQueue = Promise.resolve();
  let failure = null;
  const operations = [];
  const transactions = [];

  function recordMutation(operation) {
    operations.push(operation);
    if (failure === operation) throw new Error(`Injected ${operation} failure.`);
  }

  function models(getState) {
    return {
      user: {
        async findUnique({ where }) {
          const user = [...getState().users.values()].find((row) => matches(row, where));
          return user ? structuredClone(user) : null;
        },
        async findMany() {
          return structuredClone([...getState().users.values()]);
        },
        async update({ where, data }) {
          recordMutation("user.update");
          const user = [...getState().users.values()].find((row) => matches(row, where));
          if (!user) throw new Error("Fixture user not found.");
          Object.assign(user, structuredClone(data));
          return structuredClone(user);
        },
      },
      authSession: {
        async findUnique({ where }) {
          const session = [...getState().sessions.values()].find((row) => matches(row, where));
          if (!session) return null;
          return structuredClone({
            ...session,
            user: getState().users.get(session.userId),
          });
        },
        async update({ where, data }) {
          recordMutation("authSession.update");
          const session = [...getState().sessions.values()].find((row) => matches(row, where));
          if (!session) throw new Error("Fixture session not found.");
          Object.assign(session, structuredClone(data));
          return structuredClone(session);
        },
        async updateMany({ where, data }) {
          recordMutation("authSession.updateMany");
          let count = 0;
          for (const session of getState().sessions.values()) {
            if (matches(session, where)) {
              Object.assign(session, structuredClone(data));
              count += 1;
            }
          }
          return { count };
        },
      },
      passwordResetToken: { async updateMany() { return { count: 0 }; } },
      robot: {
        async findMany() { return []; },
      },
    };
  }

  const database = {
    ...models(() => state),
    async $transaction(callback, options) {
      const previous = transactionQueue;
      let release;
      transactionQueue = new Promise((resolve) => { release = resolve; });
      await previous;
      const candidate = structuredClone(state);
      const transaction = { options, locks: [] };
      transactions.push(transaction);
      try {
        const result = await callback({
          ...models(() => candidate),
          async $queryRaw(parts, ...values) {
            transaction.locks.push({ sql: parts.join("?").replace(/\s+/g, " "), values });
            return [];
          },
        });
        state = candidate;
        return result;
      } finally {
        release();
      }
    },
  };

  return {
    database,
    expiresAt,
    operations,
    transactions,
    snapshot: () => structuredClone(state),
    mutate: (callback) => callback(state),
    failAt: (operation) => { failure = operation; },
  };
}

mock.module(new URL("../src/config/database.js", import.meta.url), {
  namedExports: {
    prisma: new Proxy({}, {
      get(_target, property) { return fixture.database[property]; },
    }),
  },
});
mock.module(new URL("../src/utils/password.js", import.meta.url), {
  namedExports: {
    async hashPassword(password) {
      if (beforeHash) await beforeHash(password);
      return syntheticHash(password);
    },
    async verifyPassword(password, storedHash) {
      return storedHash === syntheticHash(password);
    },
    generateTemporaryPassword: () => TEMPORARY_PASSWORD,
  },
});

const {
  authenticateSession,
  changePassword,
  resetUserPassword,
  revokeSession,
  updateUserStatus,
} = await import("../src/services/auth.service.js");
process.env.FRONTEND_ORIGIN = "http://127.0.0.1:5500";
const { app } = await import("../src/app.js");

function passwordData(newPassword = NEW_PASSWORD, currentPassword = CURRENT_PASSWORD) {
  return { currentPassword, newPassword, confirmPassword: newPassword };
}

const rejectsStale = (error) => error.status === 401;

function pauseHash(t, passwords, expectedArrivals = 1) {
  let arrived;
  let release;
  const ready = new Promise((resolve) => { arrived = resolve; });
  const unblocked = new Promise((resolve) => { release = resolve; });
  let arrivalCount = 0;
  beforeHash = async (password) => {
    if (!passwords.includes(password)) return;
    arrivalCount += 1;
    if (arrivalCount === expectedArrivals) arrived();
    await unblocked;
  };
  t.after(() => {
    beforeHash = null;
    release();
  });
  return { ready, release };
}

test("password change requires the current password for regular and first-login users", async () => {
  for (const mustChangePassword of [false, true]) {
    for (const currentPassword of [undefined, null, "", 123, {}, [], "WrongPassword123!"]) {
      fixture = createDatabase({ mustChangePassword });
      const authentication = await authenticateSession(currentToken);
      const before = fixture.snapshot();
      const data = passwordData();
      if (currentPassword === undefined) delete data.currentPassword;
      else data.currentPassword = currentPassword;
      await assert.rejects(
        changePassword(USER_ID, data, authentication),
        (error) => error.status === 400,
        `accepted invalid current password for mustChangePassword=${mustChangePassword}`,
      );
      assert.deepEqual(fixture.snapshot(), before);
      assert.deepEqual(fixture.operations, []);
    }
  }
});

test("password change cannot proceed without matching authenticated session context", async () => {
  for (const authentication of [
    undefined,
    {},
    { sessionId: SESSION_ID },
    { sessionTokenHash: hashSessionToken(currentToken) },
    { sessionId: SESSION_ID, sessionTokenHash: "invalid" },
    { sessionId: UNRELATED_SESSION_ID, sessionTokenHash: hashSessionToken(unrelatedToken) },
  ]) {
    fixture = createDatabase();
    const before = fixture.snapshot();
    await assert.rejects(
      changePassword(USER_ID, passwordData(), authentication),
      (error) => error.status === 401,
    );
    assert.deepEqual(fixture.snapshot(), before);
  }
});

test("password change rotates the same session without extending expiry and revokes only other user sessions", async () => {
  fixture = createDatabase();
  const before = fixture.snapshot();
  const authentication = await authenticateSession(currentToken);
  assert.equal(authentication.sessionTokenHash, hashSessionToken(currentToken));
  const result = await changePassword(USER_ID, passwordData(), authentication);
  const after = fixture.snapshot();

  assert.equal(result.user.mustChangePassword, false);
  assert.equal(result.message, "Password changed successfully.");
  assert.equal(Object.hasOwn(result.user, "passwordHash"), false);
  assert.match(result.sessionToken, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(result.sessionToken, currentToken);
  assert.equal(result.sessionExpiresAt.getTime(), fixture.expiresAt.getTime());
  assert.equal(after.users.get(USER_ID).passwordHash, syntheticHash(NEW_PASSWORD));
  assert.equal(after.sessions.size, before.sessions.size);
  assert.equal(after.sessions.get(SESSION_ID).tokenHash, hashSessionToken(result.sessionToken));
  assert.equal(after.sessions.get(SESSION_ID).expiresAt.getTime(), fixture.expiresAt.getTime());
  assert.equal(after.sessions.get(SESSION_ID).revokedAt, null);
  assert.ok(after.sessions.get(OTHER_SESSION_ID).revokedAt instanceof Date);
  assert.deepEqual(after.sessions.get(REVOKED_SESSION_ID), before.sessions.get(REVOKED_SESSION_ID));
  assert.deepEqual(after.sessions.get(UNRELATED_SESSION_ID), before.sessions.get(UNRELATED_SESSION_ID));
  assert.deepEqual(after.users.get(OTHER_USER_ID), before.users.get(OTHER_USER_ID));
  assert.equal(await authenticateSession(currentToken), null);
  assert.equal(await authenticateSession(otherToken), null);
  const replacement = await authenticateSession(result.sessionToken);
  assert.equal(replacement.sessionId, SESSION_ID);
  assert.equal(replacement.sessionExpiresAt.getTime(), fixture.expiresAt.getTime());

  assert.equal(fixture.transactions.length, 1);
  assert.equal(fixture.transactions[0].options?.isolationLevel, "ReadCommitted");
  const locks = fixture.transactions[0].locks;
  assert.equal(locks.length, 2);
  assert.match(locks[0].sql, /FROM\s+"public"\."users".*FOR UPDATE/i);
  assert.match(locks[1].sql, /FROM\s+"public"\."auth_sessions".*FOR UPDATE/i);
});

test("two changes authenticated with the same token cannot both commit", { timeout: 5_000 }, async (t) => {
  fixture = createDatabase();
  const authentication = await authenticateSession(currentToken);
  const gate = pauseHash(t, [NEW_PASSWORD, SECOND_PASSWORD], 2);
  const pending = [
    changePassword(USER_ID, passwordData(NEW_PASSWORD), authentication),
    changePassword(USER_ID, passwordData(SECOND_PASSWORD), authentication),
  ];
  // Both calls verified the old detached credential before either transaction runs.
  await gate.ready;
  gate.release();
  const results = await Promise.allSettled(pending);
  const succeeded = results.filter((result) => result.status === "fulfilled");
  const rejected = results.filter((result) => result.status === "rejected");
  assert.equal(succeeded.length, 1);
  assert.equal(rejected.length, 1);
  assert.equal(rejectsStale(rejected[0].reason), true);
  const winner = succeeded[0].value;
  const winningPassword = results[0].status === "fulfilled" ? NEW_PASSWORD : SECOND_PASSWORD;
  assert.equal(fixture.snapshot().users.get(USER_ID).passwordHash, syntheticHash(winningPassword));
  assert.equal((await authenticateSession(winner.sessionToken)).sessionId, SESSION_ID);
  assert.equal(await authenticateSession(currentToken), null);
});

for (const invalidation of ["reset", "disable", "logout"]) {
  test(`a ${invalidation} completed while password hashing is pending prevents a stale change`, { timeout: 5_000 }, async (t) => {
    fixture = createDatabase();
    const authentication = await authenticateSession(currentToken);
    const gate = pauseHash(t, [NEW_PASSWORD]);
    const pending = changePassword(USER_ID, passwordData(), authentication);
    const rejected = assert.rejects(pending, rejectsStale);
    await gate.ready;
    if (invalidation === "reset") await resetUserPassword(USER_ID, OTHER_USER_ID);
    else if (invalidation === "disable") await updateUserStatus(USER_ID, { isActive: false }, OTHER_USER_ID);
    else assert.equal(await revokeSession(authentication.sessionId), true);
    const invalidated = fixture.snapshot();
    gate.release();
    await rejected;
    assert.deepEqual(fixture.snapshot(), invalidated);
    assert.equal(await authenticateSession(currentToken), null);
  });
}

test("an authenticated old token cannot reuse a rotated stable session ID", async () => {
  fixture = createDatabase();
  const oldAuthentication = await authenticateSession(currentToken);
  const changed = await changePassword(USER_ID, passwordData(), oldAuthentication);
  const before = fixture.snapshot();
  await assert.rejects(
    changePassword(USER_ID, passwordData(SECOND_PASSWORD, NEW_PASSWORD), oldAuthentication),
    rejectsStale,
  );
  assert.deepEqual(fixture.snapshot(), before);
  assert.equal((await authenticateSession(changed.sessionToken)).sessionId, oldAuthentication.sessionId);
});

test("logout authenticated before rotation still revokes the replacement session", async () => {
  fixture = createDatabase();
  const authentication = await authenticateSession(currentToken);
  const changed = await changePassword(USER_ID, passwordData(), authentication);
  assert.equal(await revokeSession(authentication.sessionId), true);
  assert.equal(await authenticateSession(changed.sessionToken), null);
});

test("session expiry during password hashing is rechecked before mutation", { timeout: 5_000 }, async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  fixture = createDatabase();
  const authentication = await authenticateSession(currentToken);
  const before = fixture.snapshot();
  const gate = pauseHash(t, [NEW_PASSWORD]);
  const rejected = assert.rejects(changePassword(USER_ID, passwordData(), authentication), rejectsStale);
  await gate.ready;
  t.mock.timers.tick(180_000);
  gate.release();
  await rejected;
  assert.deepEqual(fixture.snapshot(), before);
  assert.equal(await authenticateSession(currentToken), null);
});

for (const failure of ["authSession.update", "authSession.updateMany"]) {
  test(`a ${failure} failure rolls back password, token rotation and revocations`, async () => {
    fixture = createDatabase();
    const authentication = await authenticateSession(currentToken);
    const before = fixture.snapshot();
    fixture.failAt(failure);
    await assert.rejects(changePassword(USER_ID, passwordData(), authentication), /Injected/);
    assert.ok(fixture.operations.includes("user.update"));
    assert.ok(fixture.operations.includes(failure));
    assert.deepEqual(fixture.snapshot(), before);
    assert.equal((await authenticateSession(currentToken)).sessionId, SESSION_ID);
    assert.equal((await authenticateSession(otherToken)).sessionId, OTHER_SESSION_ID);
  });
}

async function startServer(t) {
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  return (path, { token = currentToken, body, method = "GET" } = {}) => fetch(origin + path, {
    method,
    headers: {
      ...(token ? { Cookie: `${COOKIE_NAME}=${token}` } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

test("HTTP password change replaces the cookie, preserves the JSON contract and completes first login", async (t) => {
  const previousNodeEnv = process.env.NODE_ENV;
  t.after(() => {
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
  });
  const request = await startServer(t);
  for (const nodeEnv of ["test", "production"]) {
    await t.test(nodeEnv, async () => {
      process.env.NODE_ENV = nodeEnv;
      fixture = createDatabase();
      assert.equal((await request("/api/robots")).status, 403);
      const response = await request("/api/auth/change-password", {
        method: "POST",
        body: passwordData(),
      });
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), {
        user: {
          id: USER_ID,
          username: "admin",
          email: null,
          displayName: "Fixture Administrator",
          role: "admin",
          isActive: true,
          mustChangePassword: false,
        },
        message: "Password changed successfully.",
      });
      const cookies = response.headers.getSetCookie();
      assert.equal(cookies.length, 1);
      const cookie = cookies[0];
      const tokenMatch = cookie.match(/^aegiron_session=([A-Za-z0-9_-]{43});/);
      assert.ok(tokenMatch, "replacement session cookie missing");
      const replacementToken = tokenMatch[1];
      assert.notEqual(replacementToken, currentToken);
      assert.match(cookie, /; Path=\/api(?:;|$)/);
      assert.match(cookie, /; HttpOnly(?:;|$)/);
      assert.match(cookie, /; SameSite=Strict(?:;|$)/);
      assert.equal(/; Secure(?:;|$)/.test(cookie), nodeEnv === "production");
      const cookieExpiry = cookie.match(/; Expires=([^;]+)/)?.[1];
      assert.equal(Date.parse(cookieExpiry), fixture.expiresAt.getTime());
      assert.equal((await request("/api/auth/me")).status, 401);
      assert.equal((await request("/api/auth/me", { token: otherToken })).status, 401);
      const me = await request("/api/auth/me", { token: replacementToken });
      assert.equal(me.status, 200);
      const meBody = await me.json();
      assert.equal(meBody.user.mustChangePassword, false);
      assert.equal(meBody.sessionExpiresAt, fixture.expiresAt.toISOString());
      assert.equal(Object.hasOwn(meBody, "sessionTokenHash"), false);
      assert.equal((await request("/api/robots", { token: replacementToken })).status, 200);
      assert.equal((await request("/api/auth/logout", { token: replacementToken, method: "POST" })).status, 200);
      assert.equal((await request("/api/auth/me", { token: replacementToken })).status, 401);
    });
  }
});

test("HTTP invalid current passwords return generic errors without a cookie or mutation", async (t) => {
  t.mock.method(console, "error", () => {});
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const request = await startServer(t);
  for (const currentPassword of [undefined, null, "", 42, "WrongPassword123!"]) {
    // Each validation case owns a fresh request window. Dedicated limiter tests
    // separately assert that repeated requests for this account receive 429.
    t.mock.timers.tick(15 * 60 * 1000 + 1);
    fixture = createDatabase();
    const before = fixture.snapshot();
    const data = passwordData();
    if (currentPassword === undefined) delete data.currentPassword;
    else data.currentPassword = currentPassword;
    const response = await request("/api/auth/change-password", { method: "POST", body: data });
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), {
      error: { code: "REQUEST_ERROR", message: "The request could not be processed." },
    });
    assert.deepEqual(response.headers.getSetCookie(), []);
    assert.deepEqual(fixture.snapshot(), before);
    assert.deepEqual(fixture.operations, []);
  }
});

test("HTTP password changes reject missing, revoked, expired and disabled authentication", async (t) => {
  const request = await startServer(t);
  for (const invalidation of ["missing", "revoked", "expired", "disabled"]) {
    fixture = createDatabase();
    fixture.mutate((state) => {
      if (invalidation === "revoked") state.sessions.get(SESSION_ID).revokedAt = new Date();
      if (invalidation === "expired") state.sessions.get(SESSION_ID).expiresAt = new Date(0);
      if (invalidation === "disabled") state.users.get(USER_ID).isActive = false;
    });
    const before = fixture.snapshot();
    const response = await request("/api/auth/change-password", {
      token: invalidation === "missing" ? null : currentToken,
      method: "POST",
      body: passwordData(),
    });
    assert.equal(response.status, 401);
    assert.deepEqual(response.headers.getSetCookie(), []);
    assert.deepEqual(fixture.snapshot(), before);
    assert.deepEqual(fixture.operations, []);
  }
});
