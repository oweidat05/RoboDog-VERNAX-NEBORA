import {
  createRobotDetectionSnapshot as createRobotDetectionSnapshotService,
  getRobotAlertSnapshot as getRobotAlertSnapshotService,
} from "../services/snapshot.service.js";

export async function createRobotDetectionSnapshot(request, response, next) {
  try {
    const result = await createRobotDetectionSnapshotService(
      request.params.robotId, request.params.detectionId, request.body,
    );
    return response.status(result.wasCreated ? 201 : 200).json(result);
  } catch (error) { return next(error); }
}

export async function getRobotAlertSnapshot(request, response, next) {
  try {
    const result = await getRobotAlertSnapshotService(
      request.params.robotId, request.params.alertId, request.query,
    );
    response.set({ "Content-Type": result.mimeType, "Content-Length": String(result.bytes.length),
      "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
    return response.status(200).send(result.bytes);
  } catch (error) { return next(error); }
}
