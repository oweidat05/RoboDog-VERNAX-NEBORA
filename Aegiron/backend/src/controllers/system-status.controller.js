import {
  createRobotSystemStatusSnapshot as createRobotSystemStatusSnapshotService,
  getRobotHeartbeatHistory as getRobotHeartbeatHistoryService,
  getRobotSystemStatus as getRobotSystemStatusService,
} from "../services/system-status.service.js";

export async function getRobotSystemStatus(request, response, next) {
  try {
    const systemStatus = await getRobotSystemStatusService(
      request.params.robotId,
    );

    return response.status(200).json(systemStatus);
  } catch (error) {
    return next(error);
  }
}
export async function getRobotHeartbeatHistory(request, response, next) {
  try {
    const heartbeatHistory = await getRobotHeartbeatHistoryService(
      request.params.robotId,
    );

    return response.status(200).json(heartbeatHistory);
  } catch (error) {
    return next(error);
  }
}
export async function createRobotSystemStatusSnapshot(request, response, next) {
  try {
    const snapshotResult = await createRobotSystemStatusSnapshotService(
      request.params.robotId,
      request.body,
    );
    return response
      .status(snapshotResult.wasCreated ? 201 : 200)
      .json(snapshotResult);
  } catch (error) {
    return next(error);
  }
}
