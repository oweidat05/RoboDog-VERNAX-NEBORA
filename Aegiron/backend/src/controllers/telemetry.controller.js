import { getLatestRobotTelemetry as getLatestRobotTelemetryService } from "../services/telemetry.service.js";

export async function getLatestRobotTelemetry(request,response,next) {
    try{
        const latestTelemetry = await getLatestRobotTelemetryService(
            request.params.robotId,
        );
        return response.status(200).json(latestTelemetry);
    }
    catch (error) {
    return next(error);
    }
}
