import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import {
  changePassword,
  createUser,
  getCurrentUser,
  getUsers,
  login,
  logout,
  resetUserPassword,
  updateUserStatus,
} from "../controllers/auth.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { requireRoot } from "../middleware/authorization.middleware.js";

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

authRouter.post("/login", loginRateLimiter, login);
authRouter.get("/me", requireAuth, getCurrentUser);
authRouter.post("/logout", requireAuth, logout);
authRouter.get("/users", requireAuth, requireRoot, getUsers);
authRouter.post("/users", requireAuth, requireRoot, createUser);
authRouter.patch(
  "/users/:id/status",
  requireAuth,
  requireRoot,
  updateUserStatus,
);
authRouter.post(
  "/users/:id/reset-password",
  requireAuth,
  requireRoot,
  resetUserPassword,
);
authRouter.post("/change-password", requireAuth, changePassword);
