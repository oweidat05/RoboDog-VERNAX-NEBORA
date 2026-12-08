import assert from "node:assert/strict";
import test from "node:test";
import { hashPassword } from "../src/utils/password.js";

const ROOT_ID = "00000000-0000-4000-8000-000000000001";
const ADMIN_ID = "00000000-0000-4000-8000-000000000002";
const OPERATOR_ID = "00000000-0000-4000-8000-000000000003";

function createMockDatabase(users) {
  const sessions = new Map();
  let sessionId = 0;

  function findUser(where) {
    if (where.username) {
      return [...users.values()].find(
        (user) => user.username === where.username,
      ) ?? null;
    }
    return users.get(where.id) ?? null;
  }

  function updateUser(where, data) {
    const user = findUser(where);
    if (!user) {
      throw new Error("Mock user not found.");
    }
    Object.assign(user, data);
    return { ...user };
  }

  const userModel = {
    findUnique: async ({ where }) => {
      const user = findUser(where);
      return user ? { ...user } : null;
    },
    create: async ({ data }) => {
      const user = {
        id: OPERATOR_ID,
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: null,
        ...data,
      };
      users.set(user.id, user);
      return { ...user };
    },
    update: async ({ where, data }) => updateUser(where, data),
  };

  const authSessionModel = {
    create: async ({ data }) => {
      const session = {
        id: `00000000-0000-4000-8000-${String(++sessionId + 100).padStart(12, "0")}`,
        revokedAt: null,
        ...data,
      };
      sessions.set(session.tokenHash, session);
      return { ...session };
    },
    findUnique: async ({ where }) => {
      const session = where.tokenHash
        ? sessions.get(where.tokenHash)
        : [...sessions.values()].find((candidate) => candidate.id === where.id);
      if (!session) return null;
      return {
        ...session,
        user: { ...users.get(session.userId) },
      };
    },
    update: async ({ where, data }) => {
      const session = [...sessions.values()].find((candidate) => candidate.id === where.id);
      if (!session) throw new Error("Mock session not found.");
      sessions.delete(session.tokenHash);
      Object.assign(session, data);
      sessions.set(session.tokenHash, session);
      return { ...session };
    },
    updateMany: async ({ where, data }) => {
      let count = 0;
      for (const session of sessions.values()) {
        const matchesId = typeof where.id === "string"
          ? session.id === where.id
          : !where.id?.not || session.id !== where.id.not;
        if (
          (!where.userId || session.userId === where.userId) &&
          matchesId &&
          (where.revokedAt !== null || session.revokedAt === null)
        ) {
          Object.assign(session, data);
          count += 1;
        }
      }
      return { count };
    },
  };

  return {
    user: userModel,
    authSession: authSessionModel,
    $transaction: async (callback) =>
      callback({
        $queryRaw: async () => [],
        user: userModel,
        authSession: authSessionModel,
        passwordResetToken: { async updateMany() { return { count: 0 }; } },
      }),
  };
}

test("ROOT and ADMIN keep normal login while a new user is forced through first login", async (t) => {
  const rootPasswordHash = await hashPassword("RootPassword123!");
  const adminPasswordHash = await hashPassword("AdminPassword123!");
  const users = new Map([
    [ROOT_ID, {
      id: ROOT_ID,
      username: "root",
      displayName: "Root",
      role: "ROOT",
      isActive: true,
      passwordHash: rootPasswordHash,
      mustChangePassword: false,
      failedLoginAttempts: 0,
      lockedUntil: null,
      lastLoginAt: null,
    }],
    [ADMIN_ID, {
      id: ADMIN_ID,
      username: "admin",
      displayName: "Admin",
      role: "ADMIN",
      isActive: true,
      passwordHash: adminPasswordHash,
      mustChangePassword: false,
      failedLoginAttempts: 0,
      lockedUntil: null,
      lastLoginAt: null,
    }],
  ]);

  t.mock.module(new URL("../src/config/database.js", import.meta.url), {
    namedExports: {
      prisma: createMockDatabase(users),
    },
  });

  const {
    authenticateSession,
    changePassword,
    createUser,
    login,
  } = await import("../src/services/auth.service.js");

  for (const credentials of [
    { username: "root", password: "RootPassword123!" },
    { username: "admin", password: "AdminPassword123!" },
  ]) {
    const result = await login(credentials);
    assert.equal(result.user.mustChangePassword, false);
  }

  const created = await createUser({
    username: "operator1",
    displayName: "Operator One",
    role: "OPERATOR",
  });
  assert.equal(created.user.mustChangePassword, true);
  assert.equal(typeof created.temporaryPassword, "string");

  const firstLogin = await login({
    username: "operator1",
    password: created.temporaryPassword,
  });
  assert.equal(firstLogin.user.mustChangePassword, true);
  const firstAuthentication = await authenticateSession(firstLogin.sessionToken);
  assert.equal(firstAuthentication.user.mustChangePassword, true);

  const changed = await changePassword(created.user.id, {
    currentPassword: created.temporaryPassword,
    newPassword: "NewOperatorPassword123!",
    confirmPassword: "NewOperatorPassword123!",
  }, firstAuthentication);
  assert.equal(changed.user.mustChangePassword, false);
  assert.equal(await authenticateSession(firstLogin.sessionToken), null);
  const changedAuthentication = await authenticateSession(changed.sessionToken);
  assert.equal(changedAuthentication.user.mustChangePassword, false);
  assert.equal(changedAuthentication.sessionId, firstAuthentication.sessionId);
  assert.equal(changed.sessionExpiresAt.getTime(), firstLogin.sessionExpiresAt.getTime());

  await assert.rejects(
    () => login({ username: "operator1", password: created.temporaryPassword }),
    (error) => error.status === 401,
  );

  const normalLogin = await login({
    username: "operator1",
    password: "NewOperatorPassword123!",
  });
  assert.equal(normalLogin.user.mustChangePassword, false);
});
