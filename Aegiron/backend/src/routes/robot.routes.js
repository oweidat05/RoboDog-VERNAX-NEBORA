import { Router } from "express";
import { getRobots } from "../controllers/robot.controller.js";
import { getRobotSystemStatus } from "../controllers/system-status.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import {
  PERMISSIONS,
  requirePermission,
} from "../middleware/authorization.middleware.js";
import { getLatestRobotTelemetry } from "../controllers/telemetry.controller.js";

export const robotRouter = Router();
const requireRobotRead = requirePermission(PERMISSIONS.ROBOT_READ);

robotRouter.get(
  "/",
  requireAuth,
  requireRobotRead,
  getRobots,
);

robotRouter.get(
  "/:robotId/system-status",
  requireAuth,
  requireRobotRead,
  getRobotSystemStatus,
);
robotRouter.get(
  "/:robotId/telemetry/latest",
  requireAuth,
  requireRobotRead,
  getLatestRobotTelemetry,
);
