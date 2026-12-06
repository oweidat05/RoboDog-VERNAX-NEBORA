import { prisma } from "../config/database.js";
import {
  generateTemporaryPassword,
  hashPassword,
  verifyPassword,
} from "../utils/password.js";
import {
  createSessionToken,
  hashSessionToken,
} from "../utils/session-token.js";
const SESSION_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const USER_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_FAILED_LOGIN_ATTEMPTS = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000;
const SESSION_DURATION_MS = 60 * 60 * 1000;

function serializeUser(user) {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    role: String(user.role).toLowerCase(),
    isActive: Boolean(user.isActive),
    mustChangePassword: Boolean(user.mustChangePassword),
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
          isActive: true,
          mustChangePassword: true,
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
          mustChangePassword: true,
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
    sessionTokenHash: tokenHash,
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

function usernameTakenError() {
  return Object.assign(new Error("Username is already taken."), {
    status: 409,
    code: "USERNAME_TAKEN",
  });
}

function isUsernameConflict(error) {
  if (error?.code !== "P2002") return false;
  const target = error.meta?.target;
  const fields = Array.isArray(target)
    ? target
    : error.meta?.driverAdapterError?.cause?.constraint?.fields;
  const index = error.meta?.driverAdapterError?.cause?.constraint?.index;
  return (Array.isArray(fields) && fields.length === 1 && fields[0] === "username")
    || target === "users_username_key" || index === "users_username_key";
}

export async function createUser(userData) {
  if (!userData || typeof userData !== "object" || Array.isArray(userData)) {
    const error = new Error("User data must be an object.");
    error.status = 400;
    throw error;
  }

  const { username, displayName, role } = userData;
  if (
    typeof username !== "string" ||
    typeof displayName !== "string" ||
    typeof role !== "string"
  ) {
    const error = new Error("Username, displayName, and role must be strings.");
    error.status = 400;
    throw error;
  }

  const normalizedUsername = username.trim().toLowerCase();
  const normalizedDisplayName = displayName.trim();
  const requestedRole = role.trim().toUpperCase();

  if (normalizedUsername.length === 0 || normalizedUsername.length > 50) {
    const error = new Error("Username must be between 1 and 50 characters.");
    error.status = 400;
    throw error;
  }

  if (normalizedDisplayName.length === 0 || normalizedDisplayName.length > 100) {
    const error = new Error("Display name must be between 1 and 100 characters.");
    error.status = 400;
    throw error;
  }

  if (requestedRole === "ROOT") {
    const error = new Error("Cannot create a ROOT user via API.");
    error.status = 400;
    throw error;
  }

  const allowedRoles = ["ADMIN", "OPERATOR", "VIEWER", "USER"];
  if (!allowedRoles.includes(requestedRole)) {
    const error = new Error(`Invalid role. Allowed roles are: ${allowedRoles.join(", ")}`);
    error.status = 400;
    throw error;
  }

  const existingUser = await prisma.user.findUnique({
    where: { username: normalizedUsername },
  });

  if (existingUser) {
    throw usernameTakenError();
  }

  const tempPassword = generateTemporaryPassword();
  const tempPasswordHash = await hashPassword(tempPassword);

  let newUser;
  try {
    newUser = await prisma.user.create({
      data: {
        username: normalizedUsername,
        displayName: normalizedDisplayName,
        passwordHash: tempPasswordHash,
        role: requestedRole,
        isActive: true,
        mustChangePassword: true,
      },
    });
  } catch (error) {
    if (isUsernameConflict(error)) throw usernameTakenError();
    throw error;
  }

  return {
    user: serializeUser(newUser),
    temporaryPassword: tempPassword,
  };
}

export async function updateUserStatus(userId, statusData, actingUserId) {
  if (typeof userId !== "string" || !USER_ID_PATTERN.test(userId)) {
    const error = new Error("User ID is invalid.");
    error.status = 400;
    throw error;
  }

  if (
    !statusData ||
    typeof statusData !== "object" ||
    Array.isArray(statusData) ||
    typeof statusData.isActive !== "boolean"
  ) {
    const error = new Error("isActive must be a boolean.");
    error.status = 400;
    throw error;
  }

  const requestedIsActive = statusData.isActive;
  if (!requestedIsActive && userId.toLowerCase() === actingUserId?.toLowerCase()) {
    const error = new Error("You cannot disable your own ROOT account.");
    error.status = 400;
    error.code = "SELF_DISABLE_NOT_ALLOWED";
    throw error;
  }

  const updatedUser = await prisma.$transaction(async (tx) => {
    const targetUser = await tx.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });

    if (!targetUser) {
      const error = new Error("User not found.");
      error.status = 404;
      throw error;
    }

    const user = await tx.user.update({
      where: { id: targetUser.id },
      data: { isActive: requestedIsActive },
      select: {
        id: true,
        username: true,
        displayName: true,
        role: true,
        isActive: true,
        mustChangePassword: true,
      },
    });

    if (!requestedIsActive) {
      await tx.authSession.updateMany({
        where: {
          userId: targetUser.id,
          revokedAt: null,
        },
        data: {
          revokedAt: new Date(),
        },
      });
    }

    return user;
  });

  return {
    user: serializeUser(updatedUser),
    message: requestedIsActive
      ? "User enabled successfully."
      : "User disabled successfully.",
  };
}

export async function resetUserPassword(userId, actingUserId) {
  if (typeof userId !== "string" || !USER_ID_PATTERN.test(userId)) {
    const error = new Error("User ID is invalid.");
    error.status = 400;
    throw error;
  }

  if (userId.toLowerCase() === actingUserId?.toLowerCase()) {
    const error = new Error("You cannot reset your own ROOT password.");
    error.status = 400;
    error.code = "SELF_RESET_NOT_ALLOWED";
    throw error;
  }

  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);

  const updatedUser = await prisma.$transaction(async (tx) => {
    const targetUser = await tx.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });

    if (!targetUser) {
      const error = new Error("User not found.");
      error.status = 404;
      throw error;
    }

    const user = await tx.user.update({
      where: { id: targetUser.id },
      data: {
        passwordHash,
        mustChangePassword: true,
        failedLoginAttempts: 0,
        lockedUntil: null,
      },
      select: {
        id: true,
        username: true,
        displayName: true,
        role: true,
        isActive: true,
        mustChangePassword: true,
      },
    });

    await tx.authSession.updateMany({
      where: {
        userId: targetUser.id,
        revokedAt: null,
      },
      data: {
        revokedAt: new Date(),
      },
    });

    return user;
  });

  return {
    user: serializeUser(updatedUser),
    temporaryPassword,
    message: "Password reset successfully.",
  };
}

export async function changePassword(userId, passwordData, authentication) {
  if (typeof userId !== "string" || !USER_ID_PATTERN.test(userId)) {
    const error = new Error("User ID is invalid.");
    error.status = 400;
    throw error;
  }

  if (!passwordData || typeof passwordData !== "object" || Array.isArray(passwordData)) {
    const error = new Error("Password data must be an object.");
    error.status = 400;
    throw error;
  }

  const { currentPassword, newPassword, confirmPassword } = passwordData;

  if (
    typeof currentPassword !== "string" ||
    currentPassword.length < 10 ||
    currentPassword.length > 128
  ) {
    const error = new Error("Current password is required and must have a valid length.");
    error.status = 400;
    throw error;
  }

  if (typeof newPassword !== "string" || typeof confirmPassword !== "string") {
    const error = new Error("New password and confirm password must be strings.");
    error.status = 400;
    throw error;
  }

  if (newPassword !== confirmPassword) {
    const error = new Error("New password and confirm password do not match.");
    error.status = 400;
    throw error;
  }

  if (newPassword.length < 10 || newPassword.length > 128) {
    const error = new Error("Password length must be between 10 and 128 characters.");
    error.status = 400;
    throw error;
  }

  if (
    !authentication ||
    typeof authentication.sessionId !== "string" ||
    !USER_ID_PATTERN.test(authentication.sessionId) ||
    typeof authentication.sessionTokenHash !== "string" ||
    !/^[a-f0-9]{64}$/.test(authentication.sessionTokenHash)
  ) {
    const error = new Error("Authentication required.");
    error.status = 401;
    throw error;
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
  });

  if (!user || !user.isActive) {
    const error = new Error("User not found or inactive.");
    error.status = 404;
    throw error;
  }

  const isCurrentValid = await verifyPassword(currentPassword, user.passwordHash);
  if (!isCurrentValid) {
    const error = new Error("Current password is incorrect.");
    error.status = 400;
    throw error;
  }

  const newPasswordHash = await hashPassword(newPassword);
  const sessionToken = createSessionToken();
  const tokenHash = hashSessionToken(sessionToken);

  return prisma.$transaction(
    async (tx) => {
      // Match login's lock order so a reset or disable cannot be overwritten.
      await tx.$queryRaw`
        SELECT "id" FROM "public"."users"
        WHERE "id" = ${user.id}::uuid
        FOR UPDATE
      `;
      const currentUser = await tx.user.findUnique({
        where: { id: user.id },
      });
      if (
        !currentUser ||
        !currentUser.isActive ||
        currentUser.passwordHash !== user.passwordHash
      ) {
        const error = new Error("Account credentials changed. Please sign in again.");
        error.status = 401;
        throw error;
      }

      await tx.$queryRaw`
        SELECT "id" FROM "public"."auth_sessions"
        WHERE "id" = ${authentication.sessionId}::uuid
          AND "user_id" = ${user.id}::uuid
        FOR UPDATE
      `;
      const session = await tx.authSession.findUnique({
        where: { id: authentication.sessionId },
      });
      const checkedAt = new Date();
      if (
        !session ||
        session.userId !== user.id ||
        session.tokenHash !== authentication.sessionTokenHash ||
        session.revokedAt !== null ||
        session.expiresAt <= checkedAt
      ) {
        const error = new Error("Session is no longer valid. Please sign in again.");
        error.status = 401;
        throw error;
      }

      const updatedUser = await tx.user.update({
        where: { id: user.id },
        data: {
          passwordHash: newPasswordHash,
          mustChangePassword: false,
        },
      });
      // Keep the ID stable so an in-flight logout still revokes this session.
      await tx.authSession.update({
        where: { id: session.id },
        data: { tokenHash },
      });
      await tx.authSession.updateMany({
        where: {
          userId: user.id,
          id: { not: session.id },
          revokedAt: null,
        },
        data: { revokedAt: checkedAt },
      });

      return {
        user: serializeUser(updatedUser),
        message: "Password changed successfully.",
        sessionToken,
        sessionExpiresAt: session.expiresAt,
      };
    },
    { isolationLevel: "ReadCommitted" },
  );
}

export async function listUsers() {
  const users = await prisma.user.findMany({
    select: {
      id: true,
      username: true,
      displayName: true,
      role: true,
      isActive: true,
      mustChangePassword: true,
      createdAt: true,
      updatedAt: true,
    },
    orderBy: {
      createdAt: "asc",
    },
  });

  return users.map((user) => ({
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    role: String(user.role).toLowerCase(),
    isActive: Boolean(user.isActive),
    mustChangePassword: Boolean(user.mustChangePassword),
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  }));
}
