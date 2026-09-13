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
    findUnique: async ({ where }) => findUser(where),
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
        id: `session-${++sessionId}`,
        revokedAt: null,
        ...data,
      };
      sessions.set(session.tokenHash, session);
      return { ...session };
    },
    findUnique: async ({ where }) => {
      const session = sessions.get(where.tokenHash);
      if (!session) return null;
      return {
        ...session,
        user: { ...users.get(session.userId) },
      };
    },
    updateMany: async ({ where, data }) => {
      for (const session of sessions.values()) {
        if (session.userId === where.userId && session.revokedAt === null) {
          Object.assign(session, data);
        }
      }
      return { count: 0 };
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
  assert.equal((await authenticateSession(firstLogin.sessionToken)).user.mustChangePassword, true);

  const changed = await changePassword(created.user.id, {
    currentPassword: created.temporaryPassword,
    newPassword: "NewOperatorPassword123!",
    confirmPassword: "NewOperatorPassword123!",
  });
  assert.equal(changed.user.mustChangePassword, false);
  assert.equal((await authenticateSession(firstLogin.sessionToken)).user.mustChangePassword, false);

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
