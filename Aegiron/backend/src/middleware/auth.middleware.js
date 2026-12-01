import { SESSION_COOKIE_NAME } from "../config/auth.js";
import { authenticateSession } from "../services/auth.service.js";

export async function requireAuth(request, response, next) {
  try {
    const sessionToken = request.cookies?.[SESSION_COOKIE_NAME];
    const authentication = await authenticateSession(sessionToken);

    if (!authentication) {
      return response.status(401).json({
        error: {
          code: "UNAUTHORIZED",
          message: "Authentication required.",
        },
      });
    }

    request.auth = authentication;
    return next();
  } catch (error) {
    return next(error);
  }
}

export async function optionalAuth(request, response, next) {
  try {
    const sessionToken = request.cookies?.[SESSION_COOKIE_NAME];
    if (!sessionToken) {
      return next();
    }
    const authentication = await authenticateSession(sessionToken);
    if (authentication) {
      request.auth = authentication;
    }
    return next();
  } catch (error) {
    return next(error);
  }
}

export function requirePasswordChangeCompleted(request, response, next) {
  if (request.auth?.user?.mustChangePassword === true) {
    return response.status(403).json({
      error: {
        code: "PASSWORD_CHANGE_REQUIRED",
        message: "Password change required before accessing this resource.",
      },
    });
  }

  return next();
}
