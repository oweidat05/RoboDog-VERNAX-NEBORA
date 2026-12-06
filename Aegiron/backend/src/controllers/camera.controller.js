import { getRobotCameras as getRobotCamerasService } from "../services/camera.service.js";
import { getCameraStreamSource } from "../services/camera-stream.service.js";
import { cameraStreamRelay } from "../services/camera-stream-relay.js";

export async function streamRobotCamera(request, response, next) {
  try {
    const source = await getCameraStreamSource(request.params.robotId, request.params.cameraId);
    cameraStreamRelay.attach(source, response);
  } catch (error) {
    if (response.destroyed) return;
    if (error.code?.startsWith("CAMERA_") || error.code === "INVALID_CAMERA_ID") {
      return response.status(error.status).json({ error: { code: error.code, message: error.message } });
    }
    return next(error);
  }
}
export async function getRobotCameras(request, response, next) {
  try {
        const result = await getRobotCamerasService(
      request.params.robotId,
    );

    return response.status(200).json(result);
  } catch (error) {
    return next(error);
  }
}
