import { prisma } from "../config/database.js";
import { isUuid } from "../utils/uuid.js";

function decimalToNumber(value) {
  if (value === null) {
    return null;
  }

  return value.toNumber();
}
export async function getLatestRobotTelemetry(robotId) {
  if (!isUuid(robotId)) {
    const error = new Error("Invalid robot ID.");
    error.status = 400;
    throw error;
  }

  const robot = await prisma.robot.findUnique({
    where: {
      id: robotId,
    },
    select: {
      id: true,
    },
  });
  if (!robot) {
    const error = new Error("Robot not found.");
    error.status = 404;
    throw error;
  }
  const latestTelemetry = await prisma.telemetrySample.findFirst({
    where: {
      robotId: robot.id,
    },
    orderBy: {
      observedAt: "desc",
    },
    select: {
      id: true,
      observedAt: true,
      receivedAt: true,
      ultrasonicFrontCm: true,
      ultrasonicLeftCm: true,
      ultrasonicRightCm: true,
      ultrasonicRearCm: true,
    },
  });
  if (!latestTelemetry) {
    return {
      telemetry: null,
    };
  }
  return {
    telemetry: {
      id: latestTelemetry.id,
      observedAt: latestTelemetry.observedAt.toISOString(),
      receivedAt: latestTelemetry.receivedAt.toISOString(),
      ultrasonic: {
        frontCm: decimalToNumber(latestTelemetry.ultrasonicFrontCm),
        leftCm: decimalToNumber(latestTelemetry.ultrasonicLeftCm),
        rightCm: decimalToNumber(latestTelemetry.ultrasonicRightCm),
        rearCm: decimalToNumber(latestTelemetry.ultrasonicRearCm),
      },
    },
  };
}
