import {
  login as loginService,
  revokeSession,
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