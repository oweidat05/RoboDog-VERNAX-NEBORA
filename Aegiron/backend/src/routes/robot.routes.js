import { Router } from "express";
import { getRobots } from "../controllers/robot.controller.js";
import { getRobotSystemStatus } from "../controllers/system-status.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import {
  getLatestRobotTelemetry,
  getRobotTelemetryHistory,
  getRobotTelemetrySamples,
} from "../controllers/telemetry.controller.js";
import { getRobotHeartbeatHistory } from "../controllers/system-status.controller.js";

export const robotRouter = Router();

robotRouter.get("/", requireAuth, getRobots);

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