import { Router } from "express";
import { getRobots } from "../controllers/robot.controller.js";

import { requireAuth } from "../middleware/auth.middleware.js";
import {
  createRobotTelemetrySample,
  getLatestRobotTelemetry,
  getRobotTelemetryHistory,
  getRobotTelemetrySamples,
} from "../controllers/telemetry.controller.js";
import {createRobotSystemStatusSnapshot, getRobotHeartbeatHistory,getRobotSystemStatus,} from "../controllers/system-status.controller.js";

export const robotRouter = Router();

robotRouter.get("/", requireAuth, getRobots);
robotRouter.post("/:robotId/system-status/snapshots",requireAuth,createRobotSystemStatusSnapshot,
);
robotRouter.get("/:robotId/system-status", requireAuth, getRobotSystemStatus);
robotRouter.get(
  "/:robotId/telemetry/latest",
  requireAuth,
  getLatestRobotTelemetry,
);
robotRouter.get(
  "/:robotId/system-status/heartbeat",
  requireAuth,
  getRobotHeartbeatHistory,
);
robotRouter.get(
  "/:robotId/telemetry/history",
  requireAuth,
  getRobotTelemetryHistory,
);
robotRouter.get(
  "/:robotId/telemetry/samples",
  requireAuth,
  getRobotTelemetrySamples,
);
robotRouter.post(
  "/:robotId/telemetry/samples",
  requireAuth,
  createRobotTelemetrySample,
);
