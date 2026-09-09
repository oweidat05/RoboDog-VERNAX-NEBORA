import { prisma } from "../config/database.js";
import { isUuid } from "../utils/uuid.js";
const HEALTH_STATUS_MAP = {
  ONLINE: "online",
  DEGRADED: "degraded",
  OFFLINE: "offline",
  NO_DATA: "no-data",
};

export async function getRobotSystemStatus(robotId) {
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
      code: true,
      name: true,
    },
  });

  if (!robot) {
    const error = new Error("Robot not found.");
    error.status = 404;
    throw error;
  }
  const subsystems = await prisma.subsystem.findMany({
    where: {
      isActive: true,
      OR: [
        {
          robotId: robot.id,
        },
        {
          robotId: null,
        },
      ],
    },
    select: {
      id: true,
      code: true,
      name: true,
      description: true,
      isCritical: true,
      displayOrder: true,
      healthSamples: {
        orderBy: {
          checkedAt: "desc",
        },
        take: 1,
        select: {
          state: true,
          checkedAt: true,
          lastHeartbeatAt: true,
          latencyMs: true,
          uptimeSeconds: true,
        },
      },
    },
    orderBy: {
      displayOrder: "asc",
    },
  });
  const formattedSubsystems = subsystems.map((subsystem) => {
    const latestHealthSample = subsystem.healthSamples[0] ?? null;

    return {
      id: subsystem.id,
      code: subsystem.code,
      name: subsystem.name,
      description: subsystem.description,
      isCritical: subsystem.isCritical,
      status: latestHealthSample
        ? HEALTH_STATUS_MAP[latestHealthSample.state]
        : "no-data",
      checkedAt: latestHealthSample?.checkedAt ?? null,
      lastHeartbeatAt: latestHealthSample?.lastHeartbeatAt ?? null,
      latencyMs: latestHealthSample?.latencyMs ?? null,
      uptimeSeconds: latestHealthSample?.uptimeSeconds ?? null,
    };
  });

  return {
    robot: robot,
    subsystems: formattedSubsystems,
  };
}
const subsystemIds = subsystems.map((subsystem) =>  {

  return subsystem.id;
});