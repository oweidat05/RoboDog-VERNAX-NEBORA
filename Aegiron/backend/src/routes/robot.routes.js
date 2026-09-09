import { Router } from "express";
import { getRobots } from "../controllers/robot.controller.js";
import { getRobotSystemStatus } from "../controllers/system-status.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { getLatestRobotTelemetry } from "../controllers/telemetry.controller.js";

export const robotRouter = Router();

robotRouter.get("/", requireAuth, getRobots);

robotRouter.get("/:robotId/system-status", requireAuth, getRobotSystemStatus);
robotRouter.get("/:robotId/telemetry/latest", requireAuth, getLatestRobotTelemetry);
