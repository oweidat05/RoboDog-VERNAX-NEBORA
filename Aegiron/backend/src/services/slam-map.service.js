import { createHash } from "node:crypto";
import { prisma } from "../config/database.js";
import { Prisma } from "../../generated/prisma/client.ts";
import { isUuid } from "../utils/uuid.js";
import { parseRfc3339Timestamp } from "../utils/timestamp.js";

export const SLAM_MAP_MAX_CELLS = 262_144;
export const SLAM_MAP_STALE_AFTER_MS = 60_000;
const MAX_COORDINATE_M = 1_000_000_000;
const MAX_FUTURE_SKEW_MS = 5 * 60_000;

function requestError(message, status = 400) {
  return Object.assign(new Error(message), { status });
}
function object(value, name, allowedKeys, requiredKeys = allowedKeys) {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || Object.keys(value).some(key => !allowedKeys.includes(key))
    || requiredKeys.some(key => !Object.hasOwn(value, key))) {
    throw requestError(`${name} must contain the declared fields only.`);
  }
  return value;
}
function number(value, name, minimum, maximum, integer = false) {
  if (typeof value !== "number" || !Number.isFinite(value)
    || value < minimum || value > maximum || (integer && !Number.isSafeInteger(value))) {
    throw requestError(`${name} is outside the allowed numeric range.`);
  }
  return value === 0 ? 0 : value;
}
function pose(value, name) {
  object(value, name, ["xM", "yM", "yawRad"]);
  return {
    xM: number(value.xM, `${name}.xM`, -MAX_COORDINATE_M, MAX_COORDINATE_M),
    yM: number(value.yM, `${name}.yM`, -MAX_COORDINATE_M, MAX_COORDINATE_M),
    yawRad: number(value.yawRad, `${name}.yawRad`, -Math.PI, Math.PI),
  };
}

export function parseSlamMapPayload(payload, now = Date.now()) {
  object(payload, "SLAM payload", ["source", "messageId", "observedAt", "map", "robotPose"],
    ["source", "messageId", "observedAt", "map"]);
  if (payload.source !== "slam-laptop") throw requestError("SLAM maps require source slam-laptop.");
  if (typeof payload.messageId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(payload.messageId)) {
    throw requestError("messageId must contain 1–128 ASCII identifier characters.");
  }
  const observedAt = parseRfc3339Timestamp(payload.observedAt, "observedAt");
  if (observedAt.getTime() > now + MAX_FUTURE_SKEW_MS) throw requestError("observedAt is too far in the future.");
  const map = object(payload.map, "map", ["frameId", "width", "height", "resolutionM", "origin", "cells"]);
  if (typeof map.frameId !== "string" || !/^[A-Za-z0-9_/-]{1,100}$/.test(map.frameId)) {
    throw requestError("map.frameId must be a bounded ASCII coordinate-frame name.");
  }
  const width = number(map.width, "map.width", 1, 1024, true);
  const height = number(map.height, "map.height", 1, 1024, true);
  const count = width * height;
  if (count > SLAM_MAP_MAX_CELLS || !Array.isArray(map.cells) || map.cells.length !== count) {
    throw requestError("map.cells must match width × height and stay within the cell limit.");
  }
  const resolutionM = number(map.resolutionM, "map.resolutionM", Number.MIN_VALUE, 1000);
  // Byte 255 encodes unknown (-1); every other byte is its integer occupancy percentage.
  const cellsBytes = Buffer.alloc(count);
  for (let index = 0; index < count; index += 1) {
    const cell = number(map.cells[index], `map.cells[${index}]`, -1, 100, true);
    cellsBytes[index] = cell === -1 ? 255 : cell;
  }
  const origin = pose(map.origin, "map.origin");
  const robotPose = payload.robotPose === undefined || payload.robotPose === null
    ? null : pose(payload.robotPose, "robotPose");
  const metadata = {
    observedAt: observedAt.toISOString(), frameId: map.frameId, width, height, resolutionM,
    origin, robotPose,
  };
  const contentHash = createHash("sha256").update(JSON.stringify(metadata)).update(cellsBytes).digest("hex");
  return { messageId: payload.messageId, observedAt, frameId: map.frameId, width, height, resolutionM,
    originXM: origin.xM, originYM: origin.yM, originYawRad: origin.yawRad, cellsBytes,
    robotXM: robotPose?.xM ?? null, robotYM: robotPose?.yM ?? null,
    robotYawRad: robotPose?.yawRad ?? null, contentHash };
}

export function formatSlamMapSnapshot(snapshot, evaluatedAt = new Date()) {
  const age = evaluatedAt.getTime() - Math.min(snapshot.observedAt.getTime(), snapshot.receivedAt.getTime());
  return {
    id: snapshot.id, robotId: snapshot.robotId, source: "slam-laptop", messageId: snapshot.messageId,
    observedAt: snapshot.observedAt.toISOString(), receivedAt: snapshot.receivedAt.toISOString(),
    frameId: snapshot.frameId, width: snapshot.width, height: snapshot.height, resolutionM: snapshot.resolutionM,
    origin: { xM: snapshot.originXM, yM: snapshot.originYM, yawRad: snapshot.originYawRad },
    cells: Array.from(snapshot.cellsBytes, value => value === 255 ? -1 : value),
    robotPose: snapshot.robotXM === null ? null
      : { xM: snapshot.robotXM, yM: snapshot.robotYM, yawRad: snapshot.robotYawRad },
    isStale: age >= SLAM_MAP_STALE_AFTER_MS,
  };
}

function validateRobotId(robotId) {
  if (!isUuid(robotId)) throw requestError("Invalid robot ID.");
}
export async function getLatestRobotSlamMap(robotId) {
  validateRobotId(robotId);
  const robot = await prisma.robot.findUnique({ where: { id: robotId }, select: { id: true } });
  if (!robot) throw requestError("Robot not found.", 404);
  // Rank maps by the same receipt-capped observation time used for freshness.
  const [snapshot] = await prisma.$queryRaw(Prisma.sql`
    SELECT "id", "robot_id" AS "robotId", "message_id" AS "messageId",
      "observed_at" AS "observedAt", "received_at" AS "receivedAt",
      "frame_id" AS "frameId", "width", "height", "resolution_m" AS "resolutionM",
      "origin_x_m" AS "originXM", "origin_y_m" AS "originYM", "origin_yaw_rad" AS "originYawRad",
      "cells_bytes" AS "cellsBytes", "robot_x_m" AS "robotXM", "robot_y_m" AS "robotYM",
      "robot_yaw_rad" AS "robotYawRad"
    FROM "slam_map_snapshots"
    WHERE "robot_id" = ${robotId}::uuid
    ORDER BY LEAST("observed_at", "received_at") DESC, "received_at" DESC, "id" DESC
    LIMIT 1
  `);
  const evaluatedAt = new Date();
  return { map: snapshot ? formatSlamMapSnapshot(snapshot, evaluatedAt) : null,
    freshness: { evaluatedAt: evaluatedAt.toISOString(), staleAfterMs: SLAM_MAP_STALE_AFTER_MS } };
}

export async function createRobotSlamMap(robotId, payload) {
  validateRobotId(robotId);
  const parsed = parseSlamMapPayload(payload);
  return prisma.$transaction(async (transaction) => {
    const robots = await transaction.$queryRaw(Prisma.sql`
      SELECT "id" FROM "robots" WHERE "id" = ${robotId}::uuid FOR NO KEY UPDATE
    `);
    if (!robots.length) throw requestError("Robot not found.", 404);
    const created = await transaction.slamMapSnapshot.createMany({
      data: { robotId, ...parsed }, skipDuplicates: true,
    });
    const snapshot = await transaction.slamMapSnapshot.findUnique({
      where: { robotId_messageId: { robotId, messageId: parsed.messageId } },
    });
    if (!snapshot) throw requestError("SLAM map could not be loaded.", 500);
    if (snapshot.contentHash !== parsed.contentHash) {
      throw requestError("This SLAM message identity already has different content.", 409);
    }
    return { map: formatSlamMapSnapshot(snapshot), wasCreated: created.count === 1 };
  }, { isolationLevel: "ReadCommitted", timeout: 10_000 });
}
