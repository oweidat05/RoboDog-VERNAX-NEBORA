import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { isUuid } from "../utils/uuid.js";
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
  if (!isUuid(robotId)) {
    const error = new Error("Invalid robot ID.");
    error.status = 400;
    throw error;
  }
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

// Provisioning is explicit; ordinary seeding never invents or silently rotates credentials.
export async function provisionRobotDeviceToken(robotId, presentedToken, { allowRotation = false } = {}) {
  if (!isUuid(robotId) || typeof presentedToken !== "string" || presentedToken.trim().length < 16) {
    const error = new Error("A valid robot ID and a device token of at least 16 characters are required.");
    error.status = 400;
    throw error;
  }
  const deviceTokenHash = hashDeviceToken(presentedToken.trim());
  return prisma.$transaction(async (tx) => {
    const robot = await tx.robot.findUnique({ where: { id: robotId }, select: { id: true, deviceTokenHash: true } });
    if (!robot) { const error = new Error("Robot not found."); error.status = 404; throw error; }
    if (robot.deviceTokenHash === deviceTokenHash) return { changed: false };
    if (robot.deviceTokenHash && !allowRotation) {
      const error = new Error("Device token already configured; explicit --rotate is required.");
      error.status = 409; throw error;
    }
    const result = await tx.robot.updateMany({
      where: { id: robotId, deviceTokenHash: robot.deviceTokenHash }, data: { deviceTokenHash },
    });
    if (result.count !== 1) { const error = new Error("Device credential changed concurrently; inspect before retrying."); error.status = 409; throw error; }
    return { changed: true };
  });
}
