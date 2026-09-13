import {
  getLatestRobotTelemetry as getLatestRobotTelemetryService,
  getRobotTelemetryHistory as getRobotTelemetryHistoryService,
  getRobotTelemetrySamples as getRobotTelemetrySamplesService,
  createRobotTelemetrySample as createRobotTelemetrySampleService,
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
        request.query.snapshot,
      );

    return response.status(200).json(telemetrySamples);
  } catch (error) {
    return next(error);
  }
}
export async function createRobotTelemetrySample(
  request,
  response,
  next,
) {
  try {
    const {
      telemetry,
      wasCreated,
    } = await createRobotTelemetrySampleService(
      request.params.robotId,
      request.body,
    );

    return response
      .status(wasCreated ? 201 : 200)
      .json({
        telemetry,
      });
  } catch (error) {
    return next(error);
  }
}
