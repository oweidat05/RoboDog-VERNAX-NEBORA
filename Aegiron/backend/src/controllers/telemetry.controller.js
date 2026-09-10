import {
  getLatestRobotTelemetry as getLatestRobotTelemetryService,
  getRobotTelemetryHistory as getRobotTelemetryHistoryService,
  getRobotTelemetrySamples as getRobotTelemetrySamplesService,
} from "../services/telemetry.service.js";
export async function getLatestRobotTelemetry(request, response, next) {
  try {
    const latestTelemetry = await getLatestRobotTelemetryService(
      request.params.robotId,
    );
    return response.status(200).json(latestTelemetry);
  } catch (error) {
    return next(error);
  }
}
export async function getRobotTelemetryHistory(request, response, next) {
  try {
    const telemetryHistory = await getRobotTelemetryHistoryService(
      request.params.robotId,
      request.query.range,
      request.query.rate,
    );
    return response.status(200).json(telemetryHistory);
  } catch (error) {
    return next(error);
  }
}
export async function getRobotTelemetrySamples(
  request,
  response,
  next,
) {
  try {
    const telemetrySamples =
      await getRobotTelemetrySamplesService(
        request.params.robotId,
        request.query.range,
        request.query.page,
        request.query.pageSize,
      );

    return response.status(200).json(telemetrySamples);
  } catch (error) {
    return next(error);
  }
}
