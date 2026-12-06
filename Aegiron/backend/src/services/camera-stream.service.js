import { prisma } from "../config/database.js";
import { isUuid } from "../utils/uuid.js";

function failure(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

export async function getCameraStreamSource(robotId, cameraId) {
  if (!isUuid(robotId) || !isUuid(cameraId)) {
    throw failure(400, "INVALID_CAMERA_ID", "Invalid robot or camera ID.");
  }
  const camera = await prisma.camera.findFirst({
    where: { id: cameraId, robotId }, select: { id: true, code: true },
  });
  if (!camera) throw failure(404, "CAMERA_NOT_FOUND", "Camera not found for this robot.");

  let sources;
  try {
    sources = JSON.parse(process.env.CAMERA_STREAM_URLS || "{}");
    if (!sources || typeof sources !== "object" || Array.isArray(sources)) throw Error();
  } catch {
    throw failure(503, "CAMERA_STREAM_CONFIGURATION", "Camera stream configuration is invalid.");
  }
  if (!Object.hasOwn(sources, camera.code)) {
    throw failure(503, "CAMERA_STREAM_NOT_CONFIGURED", "No stream configured for this camera.");
  }
  let url;
  try {
    url = new URL(sources[camera.code]);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.hash) throw Error();
  } catch {
    throw failure(503, "CAMERA_STREAM_CONFIGURATION", "Camera stream configuration is invalid.");
  }
  return { cameraId: camera.id, url: url.href };
}
