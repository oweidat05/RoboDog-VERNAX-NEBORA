import { Router } from "express";
import { getRobots } from "../controllers/robot.controller.js";
import { getRobotSystemStatus } from "../controllers/system-status.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { requireAdmin } from "../middleware/authorization.middleware.js";
import { getLatestRobotTelemetry } from "../controllers/telemetry.controller.js";

export const robotRouter = Router();

robotRouter.get("/", requireAuth, requireAdmin, getRobots);

robotRouter.get(
  "/:robotId/system-status",
  requireAuth,
  requireAdmin,
  getRobotSystemStatus,
);
robotRouter.get(
  "/:robotId/telemetry/latest",
  requireAuth,
  requireAdmin,
  getLatestRobotTelemetry,
);
