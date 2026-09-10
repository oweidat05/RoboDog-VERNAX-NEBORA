import {
  getRobotSystemStatus as getRobotSystemStatusService,
} from "../services/system-status.service.js";
import { getRobotHeartbeatHistory as getRobotHeartbeatHistoryService } from "../services/system-status.service.js";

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