import { Router, json } from "express";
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
import { getRobotCameras, streamRobotCamera } from "../controllers/camera.controller.js";
import { createRobotDetection, getRobotAlerts, getRobotAlert } from "../controllers/detection.controller.js";
import { startRobotAlertReview, updateRobotAlertReview } from "../controllers/alert-review.controller.js";
import { createRobotDetectionSnapshot, getRobotAlertSnapshot } from "../controllers/snapshot.controller.js";
import { createRobotSlamMap, getLatestRobotSlamMap } from "../controllers/slam-map.controller.js";

export const robotRouter = Router();
const requireRobotRead = requirePermission(PERMISSIONS.ROBOT_READ);

robotRouter.post(
  "/:robotId/slam/maps",
  requireAuth,
  requirePasswordChangeCompleted,
  requireAdmin,
  json({ limit: "2mb" }),
  createRobotSlamMap,
);
robotRouter.get(
  "/:robotId/slam/maps/latest",
  requireAuth,
  requirePasswordChangeCompleted,
  requireRobotRead,
  getLatestRobotSlamMap,
);

robotRouter.post(
  "/:robotId/detections/:detectionId/snapshot",
  requireAuth,
  requirePasswordChangeCompleted,
  requireAdmin,
  json({ limit: "3mb" }),
  createRobotDetectionSnapshot,
);

robotRouter.get(
  "/:robotId/alerts/:alertId/snapshot",
  requireAuth,
  requirePasswordChangeCompleted,
  requireRobotRead,
  getRobotAlertSnapshot,
);

robotRouter.post(
  "/:robotId/alerts/:alertId/reviews",
  requireAuth,
  requirePasswordChangeCompleted,
  requireAdmin,
  startRobotAlertReview,
);

robotRouter.patch(
  "/:robotId/alerts/:alertId/reviews/:reviewId",
  requireAuth,
  requirePasswordChangeCompleted,
  requireAdmin,
  updateRobotAlertReview,
);

robotRouter.get(
  "/:robotId/alerts/:alertId",
  requireAuth,
  requirePasswordChangeCompleted,
  requireRobotRead,
  getRobotAlert,
);

robotRouter.post(
  "/:robotId/detections",
  requireAuth,
  requirePasswordChangeCompleted,
  requireAdmin,
  createRobotDetection,
);

robotRouter.get(
  "/:robotId/alerts",
  requireAuth,
  requirePasswordChangeCompleted,
  requireRobotRead,
  getRobotAlerts,
);

robotRouter.get(
  "/:robotId/cameras/:cameraId/stream",
  requireAuth,
  requirePasswordChangeCompleted,
  requireRobotRead,
  streamRobotCamera,
);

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
robotRouter.get(
  "/:robotId/cameras",
  requireAuth,
  requirePasswordChangeCompleted,
  requireRobotRead,
  getRobotCameras,
);
