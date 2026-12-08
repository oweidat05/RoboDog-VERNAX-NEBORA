import { prisma } from "../config/database.js";
import { Prisma } from "../../generated/prisma/client.ts";
import { isUuid } from "../utils/uuid.js";
import { parseRfc3339Timestamp } from "../utils/timestamp.js";

const SEVERITIES = { critical: "CRITICAL", warning: "WARNING", caution: "CAUTION" };
const STATUSES = {
  pending: "PENDING", "under-review": "UNDER_REVIEW",
  verified: "VERIFIED", "false-positive": "FALSE_POSITIVE",
};
const detectionInclude = {
  camera: { select: { id: true, robotId: true, code: true, name: true } },
  aiModelVersion: { select: { modelName: true, version: true } },
  alert: { select: { id: true, publicId: true, status: true, severity: true, createdAt: true } },
};
function fail(status, message) { throw Object.assign(new Error(message), { status }); }
function object(value, fields, name) {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || Object.keys(value).some((key) => !fields.includes(key))) {
    fail(400, `${name} must contain only supported fields.`);
  }
  return value;
}
function uuid(value, name) {
  if (!isUuid(value)) fail(400, `Invalid ${name}.`);
  return value.toLowerCase();
}
function text(value, maximum, name) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > maximum
    || /[\u0000-\u001f\u007f]/.test(value)) fail(400, `Invalid ${name}.`);
  return value.trim();
}
function decimal(value, minimum, maximum, scale, name) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < minimum || value > maximum) {
    fail(400, `Invalid ${name}.`);
  }
  return new Prisma.Decimal(value).toDecimalPlaces(scale, Prisma.Decimal.ROUND_HALF_UP);
}
function timestamp(value, name) {
  const date = parseRfc3339Timestamp(value, name);
  if (date.getTime() > Date.now() + 5 * 60_000) fail(400, `${name} is too far in the future.`);
  return date;
}
function parseDetection(payload) {
  object(payload, ["detectionId", "cameraId", "model", "objectType", "confidence", "detectedAt", "severity", "gps"], "Detection");
  object(payload.model, ["name", "version"], "Model");
  if (typeof payload.severity !== "string" || !Object.hasOwn(SEVERITIES, payload.severity)) fail(400, "Invalid severity.");
  const result = {
    publicId: `DET-${uuid(payload.detectionId, "detection ID")}`,
    cameraId: uuid(payload.cameraId, "camera ID"),
    modelName: text(payload.model.name, 100, "model name"),
    modelVersion: text(payload.model.version, 50, "model version"),
    objectType: text(payload.objectType, 100, "object type"),
    confidence: decimal(payload.confidence, 0, 1, 4, "confidence"),
    detectedAt: timestamp(payload.detectedAt, "detectedAt"),
    severity: SEVERITIES[payload.severity],
    latitude: null, longitude: null, altitudeM: null, gpsObservedAt: null,
  };
  if (payload.gps != null) {
    object(payload.gps, ["latitude", "longitude", "altitudeM", "observedAt"], "GPS");
    result.latitude = decimal(payload.gps.latitude, -90, 90, 6, "latitude");
    result.longitude = decimal(payload.gps.longitude, -180, 180, 6, "longitude");
    result.gpsObservedAt = timestamp(payload.gps.observedAt, "gps.observedAt");
    if (payload.gps.altitudeM != null) result.altitudeM = decimal(payload.gps.altitudeM, -999999.99, 999999.99, 2, "altitude");
  }
  return result;
}
const number = (value) => value == null ? null : value.toNumber();
const statusName = (value) => value.toLowerCase().replaceAll("_", "-");
function formatDetection(row) {
  return {
    id: row.id, publicId: row.publicId,
    camera: { id: row.camera.id, code: row.camera.code, name: row.camera.name },
    model: { name: row.aiModelVersion.modelName, version: row.aiModelVersion.version },
    objectType: row.objectType, confidence: number(row.confidence),
    detectedAt: row.detectedAt.toISOString(), receivedAt: row.receivedAt.toISOString(),
    gps: row.latitude == null || row.longitude == null || row.gpsObservedAt == null ? null : {
      latitude: number(row.latitude), longitude: number(row.longitude), altitudeM: number(row.altitudeM),
      observedAt: row.gpsObservedAt.toISOString(),
    },
    alert: row.alert ? {
      id: row.alert.id, publicId: row.alert.publicId, status: statusName(row.alert.status),
      severity: row.alert.severity.toLowerCase(), createdAt: row.alert.createdAt.toISOString(),
    } : null,
  };
}
function equivalent(row, value, robotId) {
  const sameDecimal = (a, b) => a == null || b == null ? a == null && b == null : a.equals(b);
  return row.camera.robotId === robotId && row.cameraId === value.cameraId
    && row.aiModelVersion.modelName === value.modelName && row.aiModelVersion.version === value.modelVersion
    && row.objectType === value.objectType && sameDecimal(row.confidence, value.confidence)
    && row.detectedAt.getTime() === value.detectedAt.getTime()
    && row.alert?.severity === value.severity && row.isPrimary === true
    && sameDecimal(row.latitude, value.latitude) && sameDecimal(row.longitude, value.longitude)
    && sameDecimal(row.altitudeM, value.altitudeM)
    && (row.gpsObservedAt?.getTime() ?? null) === (value.gpsObservedAt?.getTime() ?? null);
}

// Each caller-generated UUID represents one detection event, not every retry/frame.
export async function createRobotDetection(robotId, payload) {
  robotId = uuid(robotId, "robot ID");
  const value = parseDetection(payload);
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await prisma.$transaction(async (tx) => {
        const camera = await tx.camera.findFirst({ where: { id: value.cameraId, robotId }, select: { id: true } });
        if (!camera) fail(404, "Camera not found for this robot.");
        const previous = await tx.detection.findUnique({ where: { publicId: value.publicId }, include: detectionInclude });
        if (previous) {
          if (!equivalent(previous, value, robotId)) fail(409, "Detection ID was already used with different data.");
          return { wasCreated: false, detection: formatDetection(previous) };
        }
        const model = await tx.aiModelVersion.upsert({
          where: { modelName_version: { modelName: value.modelName, version: value.modelVersion } },
          update: {}, create: { modelName: value.modelName, version: value.modelVersion },
        });
        // Both records are committed together; a failed detection cannot leave an orphan alert.
        const row = await tx.detection.create({ data: {
          publicId: value.publicId,
          camera: { connect: { id: value.cameraId } },
          aiModelVersion: { connect: { id: model.id } },
          objectType: value.objectType, confidence: value.confidence, detectedAt: value.detectedAt,
          latitude: value.latitude, longitude: value.longitude, altitudeM: value.altitudeM,
          gpsObservedAt: value.gpsObservedAt, isPrimary: true,
          alert: { create: { publicId: value.publicId.replace(/^DET-/, "ALT-"), status: "PENDING", severity: value.severity } },
        }, include: detectionInclude });
        return { wasCreated: true, detection: formatDetection(row) };
      });
    } catch (error) {
      // A simultaneous message/model insert can win a unique constraint race.
      // Start a fresh transaction so it can observe and compare that committed row.
      if (error.code !== "P2002") throw error;
      if (attempt === 2) fail(409, "Detection identity conflicts with an existing record. Retry with the original data.");
    }
  }
}

function positiveInteger(value, fallback, maximum, name) {
  if (value === undefined) return fallback;
  if (typeof value !== "string" || !/^[1-9]\d*$/.test(value)) fail(400, `Invalid ${name}.`);
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed > maximum) fail(400, `Invalid ${name}.`);
  return parsed;
}
// Read one alert through its primary detection, scoped to the requested robot.
export async function getRobotAlert(robotId, alertId) {
  robotId = uuid(robotId, "robot ID");
  alertId = uuid(alertId, "alert ID");
  return prisma.$transaction(async (tx) => {
    const robot = await tx.robot.findUnique({ where: { id: robotId }, select: { id: true, code: true, name: true } });
    if (!robot) fail(404, "Robot not found.");
    const primary = { isPrimary: true, camera: { robotId } };
    const row = await tx.alert.findFirst({
      where: { id: alertId, detections: { some: primary } },
      select: {
        id: true, publicId: true, status: true, severity: true, createdAt: true,
        detections: { where: primary, take: 1, include: {
          ...detectionInclude,
          sourceFrame: { select: { id: true, cameraId: true, mimeType: true, byteSize: true, widthPx: true, heightPx: true, capturedAt: true } },
        } },
        reviews: { orderBy: [{ startedAt: "desc" }, { id: "desc" }], take: 1,
          select: { id: true, reviewerId: true, decision: true, notes: true, startedAt: true, completedAt: true,
            reviewer: { select: { displayName: true } } } },
        tagLinks: { orderBy: { tagId: "asc" }, select: { tag: { select: { key: true, name: true } } } },
      },
    });
    if (!row || !row.detections[0]) fail(404, "Alert not found for this robot.");
    const primaryDetection = row.detections[0];
    const { alert: omitted, ...detection } = formatDetection(primaryDetection);
    const media = primaryDetection.sourceFrame;
    // The details endpoint reads only availability/size, never the image bytes.
    const stored = media ? await tx.$queryRaw`
      SELECT octet_length("content_bytes") AS "byteLength"
      FROM "media_assets" WHERE "id" = ${media.id}::uuid
    ` : [];
    const previewAvailable = !!media && media.cameraId === primaryDetection.cameraId
      && ["image/jpeg", "image/png"].includes(media.mimeType)
      && Number.isInteger(media.byteSize) && media.byteSize > 0 && media.byteSize <= 2 * 1024 * 1024
      && Number.isInteger(media.widthPx) && media.widthPx > 0 && media.widthPx <= 4096
      && Number.isInteger(media.heightPx) && media.heightPx > 0 && media.heightPx <= 4096
      && stored[0]?.byteLength === media.byteSize;
    const review = row.reviews[0];
    return { robot, alert: {
      id: row.id, publicId: row.publicId, status: statusName(row.status),
      severity: row.severity.toLowerCase(), createdAt: row.createdAt.toISOString(),
      detection: { ...detection, boundingBox: primaryDetection.boundingBox ?? null },
      media: media ? { id: media.id, mimeType: media.mimeType, byteSize: media.byteSize,
        widthPx: media.widthPx, heightPx: media.heightPx, capturedAt: media.capturedAt.toISOString(),
        previewAvailable } : null,
      latestReview: review ? {
        id: review.id, reviewerId: review.reviewerId ?? null,
        reviewer: review.reviewer?.displayName ?? "Reviewer unavailable", decision: review.decision ? statusName(review.decision) : null,
        notes: review.notes, startedAt: review.startedAt.toISOString(), completedAt: review.completedAt?.toISOString() ?? null,
      } : null,
      tags: row.tagLinks.map((link) => link.tag),
    } };
  }, { isolationLevel: "RepeatableRead" });
}
export async function getRobotAlerts(robotId, query = {}) {
  robotId = uuid(robotId, "robot ID");
  object(query, ["page", "pageSize", "status", "confidence", "search", "range"], "Query");
  const page = positiveInteger(query.page, 1, 1_000_000, "page");
  const pageSize = positiveInteger(query.pageSize, 20, 100, "pageSize");
  if (query.status !== undefined && (typeof query.status !== "string" || !Object.hasOwn(STATUSES, query.status))) fail(400, "Invalid status.");
  const ranges = { "24h": 86400000, "7d": 7 * 86400000 };
  const confidenceFilters = { high: { gte: 0.8 }, medium: { gte: 0.6, lt: 0.8 }, low: { lt: 0.6 } };
  if (query.confidence !== undefined && !Object.hasOwn(confidenceFilters, query.confidence)) fail(400, "Invalid confidence filter.");
  if (query.confidence !== undefined && typeof query.confidence !== "string") fail(400, "Invalid confidence filter.");
  if (query.range !== undefined && (typeof query.range !== "string" || !Object.hasOwn(ranges, query.range))) fail(400, "Invalid range.");
  const search = query.search === undefined ? null : text(query.search, 100, "search");
  const evaluatedAt = new Date();
  // Only the primary detection belonging to this robot is exposed.
  const detectionWhere = { isPrimary: true, camera: { robotId } };
  const matchingDetection = { ...detectionWhere,
    ...(query.confidence === undefined ? {} : { confidence: confidenceFilters[query.confidence] }) };
  const baseWhere = { detections: { some: detectionWhere } };
  const where = { detections: { some: matchingDetection },
    ...(query.status === undefined ? {} : { status: STATUSES[query.status] }),
    ...(query.range === undefined ? {} : { createdAt: { gte: new Date(evaluatedAt.getTime() - ranges[query.range]) } }),
    ...(search === null ? {} : { OR: [
      { publicId: { contains: search, mode: "insensitive" } },
      { detections: { some: { ...detectionWhere, OR: [
        { objectType: { contains: search, mode: "insensitive" } },
        { camera: { robotId, OR: [{ code: { contains: search, mode: "insensitive" } }, { name: { contains: search, mode: "insensitive" } }] } },
      ] } } },
    ] }),
  };
  return prisma.$transaction(async (tx) => {
    if (!await tx.robot.findUnique({ where: { id: robotId }, select: { id: true } })) fail(404, "Robot not found.");
    const totalCount = await tx.alert.count({ where });
    const counts = await tx.alert.groupBy({ by: ["status"], where: baseWhere, _count: { _all: true } });
    const summary = { total: 0, pending: 0, "under-review": 0, verified: 0, "false-positive": 0 };
    for (const row of counts) { summary[statusName(row.status)] = row._count._all; summary.total += row._count._all; }
    const rows = await tx.alert.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * pageSize, take: pageSize,
      include: { detections: { where: detectionWhere, take: 1, include: detectionInclude } },
    });
    return { robotId, evaluatedAt: evaluatedAt.toISOString(), summary,
      page, pageSize, totalCount, totalPages: Math.ceil(totalCount / pageSize),
      alerts: rows.map((row) => {
        const detection = formatDetection(row.detections[0]);
        const { alert, ...details } = detection;
        return { ...alert, readAt: row.readAt?.toISOString() ?? null, detection: details };
      }),
    };
  }, { isolationLevel: "RepeatableRead" });
}
