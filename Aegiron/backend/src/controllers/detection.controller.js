import {
  createRobotDetection as createRobotDetectionService,
  getRobotAlerts as getRobotAlertsService,
  getRobotAlert as getRobotAlertService,
} from "../services/detection.service.js";

export async function createRobotDetection(request, response, next) {
  try {
    const result = await createRobotDetectionService(request.params.robotId, request.body);
    return response.status(result.wasCreated ? 201 : 200).json(result);
  } catch (error) { return next(error); }
}
export async function getRobotAlerts(request, response, next) {
  try {
    return response.status(200).json(await getRobotAlertsService(request.params.robotId, request.query));
  } catch (error) { return next(error); }
}
export async function getRobotAlert(request, response, next) {
  try {
    return response.status(200).json(await getRobotAlertService(request.params.robotId, request.params.alertId));
  } catch (error) { return next(error); }
}
