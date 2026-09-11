import { prisma } from "../config/database.js";
import { verifyPassword } from "../utils/password.js";
import {
  createSessionToken,
  hashSessionToken,
} from "../utils/session-token.js";
const SESSION_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const MAX_FAILED_LOGIN_ATTEMPTS = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000;
const SESSION_DURATION_MS = 60 * 60 * 1000;

function serializeUser(user) {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    role: String(user.role).toLowerCase(),
  };
}

export async function login(credentials) {
  if (
    !credentials ||
    typeof credentials !== "object" ||
    Array.isArray(credentials)
  ) {
    const error = new Error("Login credentials must be an object.");
    error.status = 400;
    throw error;
  }

  const { username, password } = credentials;
  if (typeof username !== "string" || typeof password !== "string") {
    const error = new Error("Username and password must be strings.");
    error.status = 400;
    throw error;
  }
  const normalizedUsername = username.trim().toLowerCase();

  if (
    normalizedUsername.length === 0 ||
    normalizedUsername.length > 50 ||
    password.length < 10 ||
    password.length > 128
  ) {
    const error = new Error("Username or password has an invalid length.");
    error.status = 400;
    throw error;
  }
  const user = await prisma.user.findUnique({
    where: {
      username: normalizedUsername,
    },
  });
  if (!user) {
    const error = new Error("Invalid username or password.");
    error.status = 401;
    throw error;
  }
  if (!user.isActive) {
    const error = new Error("Invalid username or password.");
    error.status = 401;
    throw error;
  }
  const now = new Date();

  if (user.lockedUntil && user.lockedUntil > now) {
    const error = new Error("Invalid username or password.");
    error.status = 401;
    throw error;
  }

  const isPasswordValid = await verifyPassword(password, user.passwordHash);

  const loginResult = await prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`
  SELECT "id"
  FROM "public"."users"
  WHERE "id" = ${user.id}::uuid
  FOR UPDATE
`;
      const currentUser = await tx.user.findUnique({
        where: {
          id: user.id,
        },
      });
      if (
        !currentUser ||
        !currentUser.isActive ||
        currentUser.passwordHash !== user.passwordHash
      ) {
        const error = new Error("Invalid username or password.");
        error.status = 401;
        throw error;
      }
      const checkedAt = new Date();

      if (currentUser.lockedUntil && currentUser.lockedUntil > checkedAt) {
        const error = new Error("Invalid username or password.");
        error.status = 401;
        throw error;
      }
      const lockExpired =
        currentUser.lockedUntil !== null &&
        currentUser.lockedUntil <= checkedAt;

      const previousAttempts = lockExpired
        ? 0
        : currentUser.failedLoginAttempts;
      if (!isPasswordValid) {
        const failedLoginAttempts = previousAttempts + 1;

        await tx.user.update({
          where: {
            id: currentUser.id,
          },
          data: {
            failedLoginAttempts: failedLoginAttempts,
            lockedUntil:
              failedLoginAttempts >= MAX_FAILED_LOGIN_ATTEMPTS
                ? new Date(checkedAt.getTime() + LOCK_DURATION_MS)
                : null,
          },
        });

        return null;
      }
      const sessionToken = createSessionToken();
      const tokenHash = hashSessionToken(sessionToken);
      const sessionExpiresAt = new Date(
        checkedAt.getTime() + SESSION_DURATION_MS,
      );
      const updatedUser = await tx.user.update({
        where: {
          id: currentUser.id,
        },
        data: {
          failedLoginAttempts: 0,
          lockedUntil: null,
          lastLoginAt: checkedAt,
        },
        select: {
          id: true,
          username: true,
          displayName: true,
          role: true,
        },
      });

      await tx.authSession.create({
        data: {
          userId: updatedUser.id,
          tokenHash: tokenHash,
          expiresAt: sessionExpiresAt,
        },
      });

      return {
        user: serializeUser(updatedUser),
        sessionToken: sessionToken,
        sessionExpiresAt: sessionExpiresAt,
      };
    },
    {
      isolationLevel: "ReadCommitted",
    },
  );

  if (!loginResult) {
    const error = new Error("Invalid username or password.");
    error.status = 401;
    throw error;
  }

  return loginResult;
}
export async function authenticateSession(sessionToken) {
  if (
    typeof sessionToken !== "string" ||
    !SESSION_TOKEN_PATTERN.test(sessionToken)
  ) {
    return null;
  }

  const tokenHash = hashSessionToken(sessionToken);
  const checkedAt = new Date();
  const session = await prisma.authSession.findUnique({
    where: {
      tokenHash: tokenHash,
    },
    select: {
      id: true,
      expiresAt: true,
      revokedAt: true,
      user: {
        select: {
          id: true,
          username: true,
          displayName: true,
          role: true,
          isActive: true,
        },
      },
    },
  });
  if (
    !session ||
    session.revokedAt !== null ||
    session.expiresAt <= checkedAt ||
    !session.user.isActive
  ) {
    return null;
  }
  return {
    sessionId: session.id,
    sessionExpiresAt: session.expiresAt,
    user: serializeUser(session.user),
  };
  
}

export async function revokeSession(sessionId) {
  if (typeof sessionId !== "string" || sessionId.length === 0) {
    return false;
  }

  const result = await prisma.authSession.updateMany({
    where: {
      id: sessionId,
      revokedAt: null,
    },
    data: {
      revokedAt: new Date(),
    },
  });

  return result.count === 1;
}
