import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { prisma } from "../config/database.js";

export const DEVICE_TELEMETRY_SOURCE = "esp32";
export const OPERATOR_TELEMETRY_SOURCES = Object.freeze([
  "slam-laptop",
  "ai-worker",
]);

export function hashDeviceToken(token) {
  if (typeof token !== "string") {
    throw new TypeError("Device token must be a string.");
  }
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function createDeviceToken() {
  return randomBytes(32).toString("base64url");
}

function hashesMatch(left, right) {
  if (typeof left !== "string" || typeof right !== "string") {
    return false;
  }
  if (left.length !== right.length) {
    return false;
  }
  try {
    return timingSafeEqual(Buffer.from(left), Buffer.from(right));
  } catch {
    return false;
  }
}

export async function assertRobotDeviceToken(robotId, presentedToken) {
  if (typeof presentedToken !== "string" || presentedToken.trim().length < 16) {
    const error = new Error("Device authentication required for ESP32 telemetry.");
    error.status = 401;
    error.code = "DEVICE_AUTH_REQUIRED";
    throw error;
  }

  const robot = await prisma.robot.findUnique({
    where: { id: robotId },
    select: { id: true, deviceTokenHash: true },
  });

  if (!robot) {
    const error = new Error("Robot not found.");
    error.status = 404;
    throw error;
  }

  if (!robot.deviceTokenHash) {
    const error = new Error("This robot has no device token configured.");
    error.status = 403;
    error.code = "DEVICE_TOKEN_MISSING";
    throw error;
  }

  const presentedHash = hashDeviceToken(presentedToken.trim());
  if (!hashesMatch(presentedHash, robot.deviceTokenHash)) {
    const error = new Error("Invalid device token.");
    error.status = 401;
    error.code = "DEVICE_AUTH_INVALID";
    throw error;
  }

  return robot;
}
