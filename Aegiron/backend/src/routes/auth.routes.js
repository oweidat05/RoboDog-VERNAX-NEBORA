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

const forgotPasswordRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    error: {
      code: "TOO_MANY_RESET_REQUESTS",
      message: "Too many password reset requests. Please try again later.",
    },
  },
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
authRouter.delete(
  "/users/:id",
  requireAuth,
  requirePasswordChangeCompleted,
  requirePermission(PERMISSIONS.USER_MANAGEMENT_DELETE),
  deleteUser,
);
authRouter.post("/change-password", requireAuth, changePassword);
