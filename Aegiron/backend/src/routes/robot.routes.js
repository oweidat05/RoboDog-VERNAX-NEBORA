import { Router } from "express";
import { getRobots } from "../controllers/robot.controller.js";
import {
  createRobotSystemStatusSnapshot,
  getRobotHeartbeatHistory,
  getRobotSystemStatus,
} from "../controllers/system-status.controller.js";
import {
  createRobotTelemetrySample,
  getLatestRobotTelemetry,
  getRobotTelemetryHistory,
  getRobotTelemetrySamples,
} from "../controllers/telemetry.controller.js";
import {
  requireAuth,
  requirePasswordChangeCompleted,
} from "../middleware/auth.middleware.js";
import {
  PERMISSIONS,
  requireAdmin,
  requirePermission,
} from "../middleware/authorization.middleware.js";

export const robotRouter = Router();
const requireRobotRead = requirePermission(PERMISSIONS.ROBOT_READ);

robotRouter.get(
  "/",
  requireAuth,
  requirePasswordChangeCompleted,
  requireRobotRead,
  getRobots,
);

robotRouter.post(
  "/:robotId/system-status/snapshots",
  requireAuth,
  requirePasswordChangeCompleted,
  requireAdmin,
  createRobotSystemStatusSnapshot,
);

robotRouter.get(
  "/:robotId/system-status",
  requireAuth,
  requirePasswordChangeCompleted,
  requireRobotRead,
  getRobotSystemStatus,
);

robotRouter.get(
  "/:robotId/system-status/heartbeat",
  requireAuth,
  requirePasswordChangeCompleted,
  requireRobotRead,
  getRobotHeartbeatHistory,
);

robotRouter.get(
  "/:robotId/telemetry/latest",
  requireAuth,
  requirePasswordChangeCompleted,
  requireRobotRead,
  getLatestRobotTelemetry,
);

robotRouter.get(
  "/:robotId/telemetry/history",
  requireAuth,
  requirePasswordChangeCompleted,
  requireRobotRead,
  getRobotTelemetryHistory,
);

robotRouter.get(
  "/:robotId/telemetry/samples",
  requireAuth,
  requirePasswordChangeCompleted,
  requireRobotRead,
  getRobotTelemetrySamples,
);

robotRouter.post(
  "/:robotId/telemetry/samples",
  requireAuth,
  requirePasswordChangeCompleted,
  requireAdmin,
  createRobotTelemetrySample,
);
