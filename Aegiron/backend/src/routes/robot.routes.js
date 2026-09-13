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
import { requireAuth } from "../middleware/auth.middleware.js";
import { requireAdmin } from "../middleware/authorization.middleware.js";

export const robotRouter = Router();

robotRouter.get(
  "/",
  requireAuth,
  requireAdmin,
  getRobots,
);

robotRouter.post(
  "/:robotId/system-status/snapshots",
  requireAuth,
  requireAdmin,
  createRobotSystemStatusSnapshot,
);

robotRouter.get(
  "/:robotId/system-status",
  requireAuth,
  requireAdmin,
  getRobotSystemStatus,
);

robotRouter.get(
  "/:robotId/system-status/heartbeat",
  requireAuth,
  requireAdmin,
  getRobotHeartbeatHistory,
);

robotRouter.get(
  "/:robotId/telemetry/latest",
  requireAuth,
  requireAdmin,
  getLatestRobotTelemetry,
);

robotRouter.get(
  "/:robotId/telemetry/history",
  requireAuth,
  requireAdmin,
  getRobotTelemetryHistory,
);

robotRouter.get(
  "/:robotId/telemetry/samples",
  requireAuth,
  requireAdmin,
  getRobotTelemetrySamples,
);

robotRouter.post(
  "/:robotId/telemetry/samples",
  requireAuth,
  requireAdmin,
  createRobotTelemetrySample,
);
