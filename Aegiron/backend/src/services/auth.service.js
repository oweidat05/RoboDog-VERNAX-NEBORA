import { randomBytes } from "node:crypto";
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
import {
  buildPasswordResetUrl,
  sendPasswordResetEmail,
} from "../utils/email.js";
import { writeAuditLog } from "./audit.service.js";

const SESSION_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const USER_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_FAILED_LOGIN_ATTEMPTS = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000;
const SESSION_DURATION_MS = 60 * 60 * 1000;
const PASSWORD_RESET_DURATION_MS = 15 * 60 * 1000;
const GENERIC_FORGOT_PASSWORD_MESSAGE =
  "If an account with that email exists, a password reset link has been sent.";
const USER_DELETION_HOLD_MS = 3 * 24 * 60 * 60 * 1000;

function serializeUser(user) {
  return {
    id: user.id,
    username: user.username,
    email: user.email || null,
    displayName: user.displayName,
    role: String(user.role).toLowerCase(),
    isActive: Boolean(user.isActive),
    mustChangePassword: Boolean(user.mustChangePassword),
  };
}

function parseOptionalEmail(value) {
  if (value == null || value === "") {
    return null;
  }
  if (typeof value !== "string") {
    const error = new Error("Email must be a string.");
    error.status = 400;
    throw error;
  }
  const email = normalizeEmail(value);
  if (!email) {
    return null;
  }
  if (!EMAIL_PATTERN.test(email) || email.length > 254) {
    const error = new Error("Email is invalid.");
    error.status = 400;
    throw error;
  }
  return email;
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
  if (!user || user.deletedAt) {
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
          deletedAt: true,
        },
      },
    },
  });
  if (
    !session ||
    session.revokedAt !== null ||
    session.expiresAt <= checkedAt ||
    !session.user.isActive ||
    session.user.deletedAt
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
  const email = parseOptionalEmail(userData.email);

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
    const error = new Error("Username is already taken.");
    error.status = 409;
    throw error;
  }

  if (email) {
    const existingEmail = await prisma.user.findFirst({
      where: { email, deletedAt: null },
      select: { id: true },
    });
    if (existingEmail) {
      const error = new Error("Email is already taken.");
      error.status = 409;
      throw error;
    }
  }

  const tempPassword = generateTemporaryPassword();
  const tempPasswordHash = await hashPassword(tempPassword);

  const newUser = await prisma.user.create({
    data: {
      username: normalizedUsername,
      displayName: normalizedDisplayName,
      email,
      passwordHash: tempPasswordHash,
      role: requestedRole,
      isActive: true,
      mustChangePassword: true,
    },
  });

  await writeAuditLog({
    actorKind: "SYSTEM",
    action: "user.created",
    targetType: "user",
    targetId: newUser.id,
    metadata: {
      username: newUser.username,
      role: String(newUser.role).toLowerCase(),
    },
  });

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
  if (!requestedIsActive && userId === actingUserId) {
    const error = new Error("You cannot disable your own ROOT account.");
    error.status = 400;
    error.code = "SELF_DISABLE_NOT_ALLOWED";
    throw error;
  }

  const updatedUser = await prisma.$transaction(async (tx) => {
    const targetUser = await tx.user.findFirst({
      where: { id: userId, deletedAt: null },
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

  await writeAuditLog({
    actorKind: "USER",
    actorUserId: actingUserId,
    action: "user.status.changed",
    targetType: "user",
    targetId: updatedUser.id,
    metadata: {
      username: updatedUser.username,
      isActive: requestedIsActive,
    },
  });

  return {
    user: serializeUser(updatedUser),
    message: requestedIsActive
      ? "User enabled successfully."
      : "User disabled successfully.",
  };
}

export async function deleteUser(userId, actingUserId) {
  if (typeof userId !== "string" || !USER_ID_PATTERN.test(userId)) {
    const error = new Error("User ID is invalid.");
    error.status = 400;
    throw error;
  }

  if (userId === actingUserId) {
    const error = new Error("You cannot delete your own ROOT account.");
    error.status = 400;
    error.code = "SELF_DELETE_NOT_ALLOWED";
    throw error;
  }

  const deletedUser = await prisma.$transaction(async (tx) => {
    const targetUser = await tx.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: {
        id: true,
        username: true,
        role: true,
      },
    });

    if (!targetUser) {
      const error = new Error("User not found.");
      error.status = 404;
      throw error;
    }

    if (String(targetUser.role).toUpperCase() === "ROOT") {
      const error = new Error("ROOT accounts cannot be deleted.");
      error.status = 400;
      error.code = "ROOT_DELETE_NOT_ALLOWED";
      throw error;
    }

    const now = new Date();
    const tombstoneUsername = `d.${targetUser.id.replaceAll("-", "").slice(0, 12)}`;
    const burnedPasswordHash = await hashPassword(
      `deleted-${randomBytes(24).toString("hex")}`,
    );

    const user = await tx.user.update({
      where: { id: targetUser.id },
      data: {
        username: tombstoneUsername,
        email: null,
        displayName: "deleted",
        passwordHash: burnedPasswordHash,
        isActive: false,
        mustChangePassword: true,
        deletedAt: now,
      },
      select: {
        id: true,
        username: true,
        role: true,
        deletedAt: true,
      },
    });

    await tx.authSession.updateMany({
      where: { userId: targetUser.id, revokedAt: null },
      data: { revokedAt: now },
    });
    await tx.passwordResetToken.deleteMany({
      where: { userId: targetUser.id },
    });
    await tx.userDeletionHold.create({
      data: {
        originalUserId: targetUser.id,
        originalUsername: targetUser.username,
        originalRole: String(targetUser.role).toLowerCase(),
        deletedByUserId: actingUserId,
        deletedAt: now,
        purgeAt: new Date(now.getTime() + USER_DELETION_HOLD_MS),
      },
    });

    return { user, originalUsername: targetUser.username };
  });

  await writeAuditLog({
    actorKind: "USER",
    actorUserId: actingUserId,
    action: "user.deleted",
    targetType: "user",
    targetId: deletedUser.user.id,
    metadata: {
      username: deletedUser.originalUsername,
      holdDays: 3,
    },
  });

  await purgeExpiredDeletedUsers();

  return {
    message: "User deleted. Residual history is purged after 3 days.",
  };
}

export async function purgeExpiredDeletedUsers() {
  const now = new Date();
  const expiredHolds = await prisma.userDeletionHold.findMany({
    where: {
      purgedAt: null,
      purgeAt: { lte: now },
    },
  });

  for (const hold of expiredHolds) {
    const burnedPasswordHash = await hashPassword(
      `purged-${randomBytes(24).toString("hex")}`,
    );
    await prisma.$transaction(async (tx) => {
      await tx.user.updateMany({
        where: { id: hold.originalUserId, deletedAt: { not: null } },
        data: {
          displayName: "purged",
          email: null,
          passwordHash: burnedPasswordHash,
        },
      });
      await tx.userDeletionHold.update({
        where: { id: hold.id },
        data: { purgedAt: now },
      });
    });
  }

  return expiredHolds.length;
}

export async function resetUserPassword(userId, actingUserId) {
  if (typeof userId !== "string" || !USER_ID_PATTERN.test(userId)) {
    const error = new Error("User ID is invalid.");
    error.status = 400;
    throw error;
  }

  if (userId === actingUserId) {
    const error = new Error("You cannot reset your own ROOT password.");
    error.status = 400;
    error.code = "SELF_RESET_NOT_ALLOWED";
    throw error;
  }

  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);

  const updatedUser = await prisma.$transaction(async (tx) => {
    const targetUser = await tx.user.findFirst({
      where: { id: userId, deletedAt: null },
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

  await writeAuditLog({
    actorKind: "USER",
    actorUserId: actingUserId,
    action: "user.password.reset",
    targetType: "user",
    targetId: updatedUser.id,
    metadata: { username: updatedUser.username },
  });

  return {
    user: serializeUser(updatedUser),
    temporaryPassword,
    message: "Password reset successfully.",
  };
}

export async function changePassword(userId, passwordData, options = {}) {
  if (typeof userId !== "string" || userId.length === 0) {
    const error = new Error("User ID is required.");
    error.status = 400;
    throw error;
  }

  if (!passwordData || typeof passwordData !== "object" || Array.isArray(passwordData)) {
    const error = new Error("Password data must be an object.");
    error.status = 400;
    throw error;
  }

  const { currentPassword, newPassword, confirmPassword } = passwordData;
  const keepSessionId =
    typeof options.keepSessionId === "string" && options.keepSessionId.length > 0
      ? options.keepSessionId
      : null;

  if (typeof currentPassword !== "string" || currentPassword.length === 0) {
    const error = new Error("Current password is required.");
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

  const updatedUser = await prisma.$transaction(async (tx) => {
    const nextUser = await tx.user.update({
      where: { id: user.id },
      data: {
        passwordHash: newPasswordHash,
        mustChangePassword: false,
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

    // Revoke every other active session so a stolen session cannot survive a password change.
    await tx.authSession.updateMany({
      where: {
        userId: user.id,
        revokedAt: null,
        ...(keepSessionId ? { id: { not: keepSessionId } } : {}),
      },
      data: {
        revokedAt: new Date(),
      },
    });

    return nextUser;
  });

  return {
    user: serializeUser(updatedUser),
    message: "Password changed successfully.",
  };
}

export async function listUsers() {
  const users = await prisma.user.findMany({
    where: {
      deletedAt: null,
    },
    select: {
      id: true,
      username: true,
      email: true,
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
    email: user.email || null,
    displayName: user.displayName,
    role: String(user.role).toLowerCase(),
    isActive: Boolean(user.isActive),
    mustChangePassword: Boolean(user.mustChangePassword),
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  }));
}

function normalizeEmail(email) {
  return String(email || "")
    .trim()
    .toLowerCase();
}

export async function requestPasswordReset(payload) {
  const genericResponse = {
    message: GENERIC_FORGOT_PASSWORD_MESSAGE,
  };

  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return genericResponse;
  }

  const email = normalizeEmail(payload.email);
  if (!EMAIL_PATTERN.test(email) || email.length > 254) {
    return genericResponse;
  }

  const user = await prisma.user.findUnique({
    where: { email },
    select: {
      id: true,
      username: true,
      email: true,
      isActive: true,
    },
  });

  // Do not reveal whether the email exists, is inactive, or has no mailbox.
  if (!user || !user.isActive || !user.email) {
    return genericResponse;
  }

  const rawToken = createSessionToken();
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = new Date(Date.now() + PASSWORD_RESET_DURATION_MS);

  await prisma.$transaction(async (tx) => {
    await tx.passwordResetToken.updateMany({
      where: {
        userId: user.id,
        usedAt: null,
      },
      data: {
        usedAt: new Date(),
      },
    });

    await tx.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash,
        expiresAt,
      },
    });
  });

  const resetUrl = buildPasswordResetUrl(rawToken);
  let delivery = "failed";
  try {
    const sent = await sendPasswordResetEmail({
      to: user.email,
      username: user.username,
      resetUrl,
    });
    delivery = sent?.delivery || "smtp";
  } catch (error) {
    console.error("[password-reset] mail delivery failed:", error);
  }

  await writeAuditLog({
    actorKind: "ANONYMOUS",
    action: "user.password.reset.requested",
    targetType: "user",
    targetId: user.id,
    metadata: {
      delivery,
    },
  });

  return genericResponse;
}

export async function completePasswordReset(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    const error = new Error("Reset data must be an object.");
    error.status = 400;
    throw error;
  }

  const { token, newPassword, confirmPassword } = payload;

  if (typeof token !== "string" || !SESSION_TOKEN_PATTERN.test(token)) {
    const error = new Error("Reset token is invalid or expired.");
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

  const tokenHash = hashSessionToken(token);
  const now = new Date();
  const passwordHash = await hashPassword(newPassword);

  const updatedUser = await prisma.$transaction(async (tx) => {
    const resetToken = await tx.passwordResetToken.findUnique({
      where: { tokenHash },
      include: {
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
      !resetToken ||
      resetToken.usedAt !== null ||
      resetToken.expiresAt <= now ||
      !resetToken.user?.isActive
    ) {
      const error = new Error("Reset token is invalid or expired.");
      error.status = 400;
      throw error;
    }

    await tx.passwordResetToken.update({
      where: { id: resetToken.id },
      data: { usedAt: now },
    });

    await tx.passwordResetToken.updateMany({
      where: {
        userId: resetToken.userId,
        usedAt: null,
        id: { not: resetToken.id },
      },
      data: { usedAt: now },
    });

    const user = await tx.user.update({
      where: { id: resetToken.userId },
      data: {
        passwordHash,
        mustChangePassword: false,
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
        userId: resetToken.userId,
        revokedAt: null,
      },
      data: {
        revokedAt: now,
      },
    });

    return user;
  });

  return {
    user: serializeUser(updatedUser),
    message: "Password reset successfully. You can sign in with your new password.",
  };
}
