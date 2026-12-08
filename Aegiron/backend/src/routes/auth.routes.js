import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import {
  changePassword,
  createUser,
  forgotPassword,
  getCurrentUser,
  getUsers,
  login,
  logout,
  resetPasswordWithToken,
  resetUserPassword,
  updateUserStatus,
  deleteUser,
} from "../controllers/auth.controller.js";
import {
  requireAuth,
  requirePasswordChangeCompleted,
} from "../middleware/auth.middleware.js";
import {
  PERMISSIONS,
  requirePermission,
} from "../middleware/authorization.middleware.js";

export const authRouter = Router();

const loginRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: {
    error: {
      code: "TOO_MANY_LOGIN_ATTEMPTS",
      message: "Too many login attempts. Please try again later.",
    },
  },
});

// Single-process account budget, shared across sessions and source addresses.
// Count every admitted request: refunds let concurrent/successful requests evade
// the limit. This does not change login lockout or revoke any session.
const changePasswordRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  keyGenerator: (request) => request.auth.user.id.toLowerCase(),
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    error: {
      code: "TOO_MANY_PASSWORD_CHANGE_ATTEMPTS",
      message: "Too many password-change attempts. Please wait up to 15 minutes before trying again.",
    },
  },
});

const forgotPasswordRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: { code: "TOO_MANY_RESET_REQUESTS", message: "Too many password reset requests. Please try again later." } },
});

authRouter.post("/login", loginRateLimiter, login);
authRouter.post(
  "/forgot-password",
  forgotPasswordRateLimiter,
  forgotPassword,
);
authRouter.post(
  "/reset-password",
  forgotPasswordRateLimiter,
  resetPasswordWithToken,
);
authRouter.get("/me", requireAuth, getCurrentUser);
authRouter.post("/logout", requireAuth, logout);
authRouter.get(
  "/users",
  requireAuth,
  requirePasswordChangeCompleted,
  requirePermission(PERMISSIONS.USER_MANAGEMENT_VIEW),
  getUsers,
);
authRouter.post(
  "/users",
  requireAuth,
  requirePasswordChangeCompleted,
  requirePermission(PERMISSIONS.USER_MANAGEMENT_CREATE),
  createUser,
);
authRouter.patch(
  "/users/:id/status",
  requireAuth,
  requirePasswordChangeCompleted,
  requirePermission(PERMISSIONS.USER_MANAGEMENT_STATUS),
  updateUserStatus,
);
authRouter.post(
  "/users/:id/reset-password",
  requireAuth,
  requirePasswordChangeCompleted,
  requirePermission(PERMISSIONS.USER_MANAGEMENT_RESET_PASSWORD),
  resetUserPassword,
);
authRouter.post("/change-password", requireAuth, changePasswordRateLimiter, changePassword);

authRouter.delete(
  "/users/:id", requireAuth, requirePasswordChangeCompleted,
  requirePermission(PERMISSIONS.USER_MANAGEMENT_DELETE), deleteUser,
);
