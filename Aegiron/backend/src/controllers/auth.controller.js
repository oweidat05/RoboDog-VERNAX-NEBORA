import {
  changePassword as changePasswordService,
  completePasswordReset as completePasswordResetService,
  createUser as createUserService,
  listUsers as listUsersService,
  login as loginService,
  requestPasswordReset as requestPasswordResetService,
  revokeSession,
  resetUserPassword as resetUserPasswordService,
  updateUserStatus as updateUserStatusService,
  deleteUser as deleteUserService,
} from "../services/auth.service.js";

import { SESSION_COOKIE_NAME } from "../config/auth.js";

export async function login(request, response, next) {
  try {
    const result = await loginService(request.body);
    response.cookie(SESSION_COOKIE_NAME, result.sessionToken, {
      httpOnly: true,
      sameSite: "strict",
      secure: process.env.NODE_ENV === "production",
      expires: result.sessionExpiresAt,
      path: "/api",
    });
    return response.status(200).json({
      user: result.user,
      sessionExpiresAt: result.sessionExpiresAt,
    });
  } catch (error) {
    next(error);
  }
}

export function getCurrentUser(request, response) {
  return response.status(200).json({
    user: request.auth.user,
    sessionExpiresAt: request.auth.sessionExpiresAt,
  });
}

export async function getUsers(request, response, next) {
  try {
    const users = await listUsersService();
    return response.status(200).json({ users });
  } catch (error) {
    return next(error);
  }
}

export async function logout(request, response, next) {
  try {
    if (request.auth?.sessionId) {
      await revokeSession(request.auth.sessionId);
    }
    response.clearCookie(SESSION_COOKIE_NAME, {
      httpOnly: true,
      sameSite: "strict",
      secure: process.env.NODE_ENV === "production",
      path: "/api",
    });
    return response.status(200).json({
      message: "Logged out successfully.",
    });
  } catch (error) {
    return next(error);
  }
}

export async function createUser(request, response, next) {
  try {
    const result = await createUserService(request.body);
    return response.status(201).json(result);
  } catch (error) {
    if (error.code === "USERNAME_TAKEN" || error.code === "EMAIL_TAKEN") {
      return response.status(409).json({
        error: { code: error.code, message: error.code === "EMAIL_TAKEN" ? "Email is already taken." : "Username is already taken." },
      });
    }
    return next(error);
  }
}

export async function changePassword(request, response, next) {
  try {
    const result = await changePasswordService(
      request.auth.user.id,
      request.body,
      request.auth,
    );
    response.cookie(SESSION_COOKIE_NAME, result.sessionToken, {
      httpOnly: true,
      sameSite: "strict",
      secure: process.env.NODE_ENV === "production",
      expires: result.sessionExpiresAt,
      path: "/api",
    });
    return response.status(200).json({
      user: result.user,
      message: result.message,
    });
  } catch (error) {
    return next(error);
  }
}

export async function forgotPassword(request, response, next) {
  try {
    const result = await requestPasswordResetService(request.body);
    return response.status(200).json(result);
  } catch (error) {
    return next(error);
  }
}

export async function resetPasswordWithToken(request, response, next) {
  try {
    const result = await completePasswordResetService(request.body);
    return response.status(200).json(result);
  } catch (error) {
    return next(error);
  }
}

export async function updateUserStatus(request, response, next) {
  try {
    const result = await updateUserStatusService(
      request.params.id,
      request.body,
      request.auth.user.id,
    );
    return response.status(200).json(result);
  } catch (error) {
    if (error.code === "SELF_DISABLE_NOT_ALLOWED") {
      return response.status(400).json({
        error: {
          code: error.code,
          message: error.message,
        },
      });
    }
    return next(error);
  }
}

export async function deleteUser(request, response, next) {
  try {
    const result = await deleteUserService(
      request.params.id,
      request.auth.user.id,
    );
    return response.status(200).json(result);
  } catch (error) {
    if (error.code === "USER_HAS_OPEN_REVIEWS") {
      return response.status(409).json({
        error: {
          code: "USER_HAS_OPEN_REVIEWS",
          message: "Complete this user's open alert reviews before deleting the account.",
        },
      });
    }
    if (
      error.code === "SELF_DELETE_NOT_ALLOWED" ||
      error.code === "ROOT_DELETE_NOT_ALLOWED"
    ) {
      return response.status(400).json({
        error: {
          code: error.code,
          message: error.message,
        },
      });
    }
    return next(error);
  }
}

export async function resetUserPassword(request, response, next) {
  try {
    const result = await resetUserPasswordService(
      request.params.id,
      request.auth.user.id,
    );
    return response.status(200).json(result);
  } catch (error) {
    if (error.code === "SELF_RESET_NOT_ALLOWED") {
      return response.status(400).json({
        error: {
          code: error.code,
          message: error.message,
        },
      });
    }
    return next(error);
  }
}
