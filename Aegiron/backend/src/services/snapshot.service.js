import sharp from "sharp";
import { prisma } from "../config/database.js";
import { Prisma } from "../../generated/prisma/client.ts";
import { isUuid } from "../utils/uuid.js";
import { parseRfc3339Timestamp } from "../utils/timestamp.js";

export const MAX_SNAPSHOT_BYTES = 2 * 1024 * 1024;
const MAX_PIXELS = 16_777_216;
const MAX_DIMENSION = 4096;
const MIME_FORMATS = { "image/jpeg": "jpeg", "image/png": "png" };
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const CRC_TABLE = Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});
const mediaSelect = {
  id: true, cameraId: true, mimeType: true, byteSize: true,
  widthPx: true, heightPx: true, capturedAt: true, contentBytes: true,
};
function fail(status, message) { throw Object.assign(new Error(message), { status }); }
function uuid(value, name) {
  if (!isUuid(value)) fail(400, `Invalid ${name}.`);
  return value.toLowerCase();
}
function object(value, allowed, name) {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || Object.keys(value).some((key) => !allowed.includes(key))) {
    fail(400, `${name} must contain only supported fields.`);
  }
}
function parseBoundingBox(value) {
  if (value == null) return null;
  object(value, ["x", "y", "width", "height"], "Bounding box");
  for (const field of ["x", "y", "width", "height"]) {
    if (typeof value[field] !== "number" || !Number.isFinite(value[field])
      || value[field] < 0 || value[field] > 1) fail(400, "Invalid normalized bounding box.");
  }
  if (value.width <= 0 || value.height <= 0
    || new Prisma.Decimal(value.x).plus(value.width).gt(1)
    || new Prisma.Decimal(value.y).plus(value.height).gt(1)) {
    fail(400, "Bounding box must fit inside the image.");
  }
  return { x: value.x, y: value.y, width: value.width, height: value.height };
}
function parseBytes(value) {
  if (typeof value !== "string" || !value.length
    || value.length > 4 * Math.ceil(MAX_SNAPSHOT_BYTES / 3)
    || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    fail(400, "Snapshot must be canonical base64 of at most 2 MiB.");
  }
  const bytes = Buffer.from(value, "base64");
  if (!bytes.length || bytes.length > MAX_SNAPSHOT_BYTES || bytes.toString("base64") !== value) {
    fail(400, "Snapshot must be canonical base64 of at most 2 MiB.");
  }
  return bytes;
}
function validateContainer(bytes, mimeType) {
  if (mimeType === "image/jpeg") {
    if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff
      || bytes[bytes.length - 2] !== 0xff || bytes[bytes.length - 1] !== 0xd9) {
      fail(400, "JPEG markers are incomplete or invalid.");
    }
    let offset = 2;
    while (offset < bytes.length) {
      if (bytes[offset] !== 0xff) fail(400, "Invalid JPEG marker.");
      while (bytes[offset] === 0xff) offset++;
      const marker = bytes[offset++];
      if (marker === 0xd9) {
        if (offset !== bytes.length) fail(400, "JPEG must contain exactly one image.");
        return;
      }
      if (marker === 0xd8 || marker === 0 || marker === undefined
        || (marker >= 0xd0 && marker <= 0xd7)) fail(400, "Invalid JPEG marker sequence.");
      if (marker === 0x01) continue;
      if (offset + 2 > bytes.length) fail(400, "Incomplete JPEG segment.");
      const length = bytes.readUInt16BE(offset), end = offset + length;
      if (length < 2 || end > bytes.length) fail(400, "Incomplete JPEG segment.");
      if (marker === 0xe2 && bytes.toString("ascii", offset + 2, offset + 6) === "MPF\0") {
        fail(400, "Multi-picture JPEG evidence is not supported.");
      }
      offset = end;
      if (marker === 0xda) {
        // Skip entropy bytes and escaped/restart markers until the next real marker.
        while (offset < bytes.length) {
          if (bytes[offset] !== 0xff) { offset++; continue; }
          let next = offset + 1;
          while (bytes[next] === 0xff) next++;
          if (bytes[next] === 0 || (bytes[next] >= 0xd0 && bytes[next] <= 0xd7)) {
            offset = next + 1; continue;
          }
          break;
        }
      }
    }
    fail(400, "JPEG image is incomplete.");
  }
  if (!bytes.subarray(0, 8).equals(PNG_SIGNATURE)) fail(400, "Invalid PNG signature.");
  let offset = 8, ended = false, sawPixels = false;
  while (offset + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(offset), end = offset + length + 12;
    if (end > bytes.length) fail(400, "PNG chunk is incomplete.");
    const type = bytes.toString("ascii", offset + 4, offset + 8);
    if ((offset === 8 && (type !== "IHDR" || length !== 13)) || type === "acTL") {
      fail(400, "PNG must contain one non-animated image.");
    }
    let crc = 0xffffffff;
    for (let index = offset + 4; index < end - 4; index++) crc = CRC_TABLE[(crc ^ bytes[index]) & 0xff] ^ (crc >>> 8);
    if (((crc ^ 0xffffffff) >>> 0) !== bytes.readUInt32BE(end - 4)) fail(400, "Invalid PNG checksum.");
    if (type === "IDAT") sawPixels = true;
    if (type === "IEND") {
      if (length !== 0 || end !== bytes.length || !sawPixels) fail(400, "Invalid PNG ending.");
      ended = true; break;
    }
    offset = end;
  }
  if (!ended) fail(400, "PNG image is incomplete.");
}
async function parseSnapshot(payload) {
  object(payload, ["mimeType", "dataBase64", "capturedAt", "boundingBox"], "Snapshot");
  if (typeof payload.mimeType !== "string" || !Object.hasOwn(MIME_FORMATS, payload.mimeType)) {
    fail(400, "Only JPEG and PNG snapshots are supported.");
  }
  const capturedAt = parseRfc3339Timestamp(payload.capturedAt, "capturedAt");
  if (capturedAt.getTime() > Date.now() + 5 * 60_000) fail(400, "capturedAt is too far in the future.");
  const boundingBox = parseBoundingBox(payload.boundingBox);
  const contentBytes = parseBytes(payload.dataBase64);
  validateContainer(contentBytes, payload.mimeType);
  let metadata;
  try {
    const decoder = sharp(contentBytes, { failOn: "warning", limitInputPixels: MAX_PIXELS, animated: true });
    metadata = await decoder.metadata();
    if (metadata.format !== MIME_FORMATS[payload.mimeType] || (metadata.pages ?? 1) !== 1
      || (metadata.orientation ?? 1) !== 1 || !Number.isInteger(metadata.width)
      || !Number.isInteger(metadata.height) || metadata.width < 1 || metadata.height < 1
      || metadata.width > MAX_DIMENSION || metadata.height > MAX_DIMENSION
      || metadata.width * metadata.height > MAX_PIXELS) {
      fail(400, "Invalid snapshot format, dimensions, orientation or page count.");
    }
    // Reading headers is insufficient: force decoding every pixel before storing evidence.
    await decoder.raw().toBuffer();
  } catch (error) {
    if (error.status === 400) throw error;
    fail(400, "Snapshot could not be fully decoded.");
  }
  return { mimeType: payload.mimeType, contentBytes, capturedAt, boundingBox,
    widthPx: metadata.width, heightPx: metadata.height, byteSize: contentBytes.length };
}
function hasValidMedia(media) {
  return media && Object.hasOwn(MIME_FORMATS, media.mimeType)
    && Number.isInteger(media.byteSize) && media.byteSize > 0 && media.byteSize <= MAX_SNAPSHOT_BYTES
    && Number.isInteger(media.widthPx) && media.widthPx > 0 && media.widthPx <= MAX_DIMENSION
    && Number.isInteger(media.heightPx) && media.heightPx > 0 && media.heightPx <= MAX_DIMENSION
    && media.widthPx * media.heightPx <= MAX_PIXELS
    && media.capturedAt instanceof Date && Number.isFinite(media.capturedAt.getTime())
    && media.contentBytes instanceof Uint8Array && media.contentBytes.length === media.byteSize;
}
function equivalent(media, box, value) {
  const sameBox = box == null || value.boundingBox == null ? box == null && value.boundingBox == null
    : ["x", "y", "width", "height"].every((key) => box[key] === value.boundingBox[key])
      && Object.keys(box).length === 4;
  return hasValidMedia(media) && media.mimeType === value.mimeType
    && media.widthPx === value.widthPx && media.heightPx === value.heightPx
    && media.capturedAt.getTime() === value.capturedAt.getTime()
    && Buffer.from(media.contentBytes).equals(value.contentBytes) && sameBox;
}
function result(detectionId, media, boundingBox, wasCreated) {
  return { wasCreated, detectionId, media: {
    id: media.id, mimeType: media.mimeType, byteSize: media.byteSize,
    widthPx: media.widthPx, heightPx: media.heightPx,
    capturedAt: media.capturedAt.toISOString(), previewAvailable: true,
  }, boundingBox };
}

export async function createRobotDetectionSnapshot(robotId, detectionId, payload) {
  robotId = uuid(robotId, "robot ID"); detectionId = uuid(detectionId, "detection ID");
  const value = await parseSnapshot(payload);
  return prisma.$transaction(async (tx) => {
    const where = { id: detectionId, isPrimary: true, camera: { robotId }, alertId: { not: null } };
    const initial = await tx.detection.findFirst({ where, select: { id: true, alertId: true } });
    if (!initial) fail(404, "Primary detection not found for this robot.");
    // Review writers use this same parent lock. Evidence can only be attached before review starts.
    await tx.$queryRaw`SELECT "id" FROM "alerts" WHERE "id" = ${initial.alertId}::uuid FOR UPDATE`;
    await tx.$queryRaw`SELECT "id" FROM "detections" WHERE "id" = ${detectionId}::uuid FOR UPDATE`;
    const detection = await tx.detection.findFirst({ where, select: {
      id: true, cameraId: true, alertId: true, sourceFrameId: true, boundingBox: true, detectedAt: true,
      alert: { select: { status: true } }, sourceFrame: { select: mediaSelect },
    } });
    if (!detection || detection.alertId !== initial.alertId) fail(404, "Primary detection not found for this robot.");
    if (value.capturedAt.getTime() > detection.detectedAt.getTime()) {
      fail(400, "The source frame must be captured no later than its detection.");
    }
    if (detection.sourceFrameId !== null) {
      if (detection.sourceFrame?.cameraId !== detection.cameraId
        || !equivalent(detection.sourceFrame, detection.boundingBox, value)) {
        fail(409, "This detection already has different or legacy evidence.");
      }
      return result(detectionId, detection.sourceFrame, detection.boundingBox ?? null, false);
    }
    if (detection.alert?.status !== "PENDING") fail(409, "Evidence cannot be attached after review starts.");
    const media = await tx.mediaAsset.create({ data: {
      cameraId: detection.cameraId, storageKey: `db/detection/${detectionId}`,
      mimeType: value.mimeType, byteSize: value.byteSize, widthPx: value.widthPx,
      heightPx: value.heightPx, capturedAt: value.capturedAt, contentBytes: value.contentBytes,
    }, select: mediaSelect });
    await tx.detection.update({ where: { id: detectionId }, data: {
      sourceFrameId: media.id, boundingBox: value.boundingBox ?? Prisma.DbNull,
    }, select: { id: true } });
    return result(detectionId, media, value.boundingBox, true);
  }, { isolationLevel: "ReadCommitted" });
}

export async function getRobotAlertSnapshot(robotId, alertId, query = {}) {
  robotId = uuid(robotId, "robot ID"); alertId = uuid(alertId, "alert ID");
  object(query, ["mediaId"], "Snapshot query");
  const mediaId = uuid(query.mediaId, "media ID");
  const detection = await prisma.detection.findFirst({ where: {
    alertId, isPrimary: true, camera: { robotId }, sourceFrameId: mediaId,
  }, select: { cameraId: true, sourceFrame: { select: mediaSelect } } });
  const media = detection?.sourceFrame;
  if (!hasValidMedia(media) || media.id !== mediaId || media.cameraId !== detection.cameraId) {
    fail(404, "Snapshot not available for this alert and robot.");
  }
  const bytes = Buffer.from(media.contentBytes);
  // A metadata-only legacy record never becomes a downloadable URL.
  try { validateContainer(bytes, media.mimeType); }
  catch { fail(404, "Snapshot content does not match its metadata."); }
  return { mimeType: media.mimeType, bytes };
}
