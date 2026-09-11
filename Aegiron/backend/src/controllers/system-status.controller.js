import {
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
