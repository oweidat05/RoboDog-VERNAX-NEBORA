import {
  getLatestRobotTelemetry as getLatestRobotTelemetryService,
  getRobotTelemetryHistory as getRobotTelemetryHistoryService,
  getRobotTelemetrySamples as getRobotTelemetrySamplesService,
  createRobotTelemetrySample as createRobotTelemetrySampleService,
} from "../services/telemetry.service.js";
import {
  DEVICE_TELEMETRY_SOURCE,
  assertRobotDeviceToken,
} from "../services/device-auth.service.js";
import { writeAuditFromRequest } from "../services/audit.service.js";
import { hasPermission, PERMISSIONS } from "../middleware/authorization.middleware.js";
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
    const deviceToken = request.get("x-device-token");
    const source = request.body?.source;
    let ingestChannel = "operator";

    if (typeof deviceToken === "string" && deviceToken.trim().length > 0) {
      await assertRobotDeviceToken(request.params.robotId, deviceToken);
      if (source !== DEVICE_TELEMETRY_SOURCE) {
        const error = new Error("Device credentials can only ingest ESP32 telemetry.");
        error.status = 403;
        error.code = "DEVICE_SOURCE_MISMATCH";
        throw error;
      }
      ingestChannel = "device";
    } else {
      if (!request.auth?.user) {
        return response.status(401).json({
          error: {
            code: "UNAUTHORIZED",
            message: "Authentication required.",
          },
        });
      }
      if (request.auth.user.mustChangePassword === true) {
        return response.status(403).json({
          error: {
            code: "PASSWORD_CHANGE_REQUIRED",
            message: "Password change required before accessing this resource.",
          },
        });
      }
      if (
        !hasPermission(request.auth.user.role, PERMISSIONS.ROBOT_READ) ||
        !["root", "admin"].includes(String(request.auth.user.role).toLowerCase())
      ) {
        return response.status(403).json({
          error: {
            code: "FORBIDDEN",
            message: "Administrator access required.",
          },
        });
      }
      if (source === DEVICE_TELEMETRY_SOURCE) {
        return response.status(403).json({
          error: {
            code: "DEVICE_AUTH_REQUIRED",
            message:
              "ESP32 telemetry requires a device token. Operator sessions cannot spoof the robot.",
          },
        });
      }
    }

    const {
      telemetry,
      wasCreated,
    } = await createRobotTelemetrySampleService(
      request.params.robotId,
      request.body,
    );

    await writeAuditFromRequest(request, {
      actorKind: ingestChannel === "device" ? "SYSTEM" : "USER",
      actorUserId: ingestChannel === "device" ? null : request.auth?.user?.id,
      action:
        ingestChannel === "device"
          ? "telemetry.ingest.device"
          : "telemetry.ingest.operator",
      targetType: "robot",
      targetId: request.params.robotId,
      metadata: {
        source,
        messageId: request.body?.messageId ?? null,
      },
    });

    return response
      .status(wasCreated ? 201 : 200)
      .json({
        telemetry,
      });
  } catch (error) {
    return next(error);
  }
}
