import { prisma } from "../config/database.js";
import { isUuid } from "../utils/uuid.js";
const HEALTH_STATUS_MAP = {
  ONLINE: "online",
  DEGRADED: "degraded",
  OFFLINE: "offline",
  NO_DATA: "no-data",
};
const EVENT_TYPE_MAP = {
  RECOVERY: "recovery",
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

    const subsystemIds = subsystems.map((subsystem) => {
    return subsystem.id;
  });

  const recentEvents = await prisma.systemEvent.findMany({
    where: {
      subsystemId: {
        in: subsystemIds,
      },
    },
    orderBy: {
      occurredAt: "desc",
    },
    take: 5,
    select: {
      id: true,
      type: true,
      title: true,
      description: true,
      occurredAt: true,
      subsystem: {
        select: {
          code: true,
          name: true,
        },
      },
    },
  });

  const formattedEvents = recentEvents.map((event) => {
    return {
      id: event.id,
      type: EVENT_TYPE_MAP[event.type],
      title: event.title,
      description: event.description,
      occurredAt: event.occurredAt.toISOString(),
      subsystem: {
        code: event.subsystem.code,
        name: event.subsystem.name,
      },
    };
  });

  return {
    robot: robot,
    subsystems: formattedSubsystems,
    events: formattedEvents,
  };
}
export async function getRobotHeartbeatHistory(robotId) {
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
const bucketCount = 30;
const bucketDurationMs = 60 * 1000;
const windowEnd = new Date();
const windowStart = new Date(windowEnd.getTime() - bucketCount * bucketDurationMs);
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
      healthSamples: {
        where: {
          checkedAt: {
            gte: windowStart,
            lt: windowEnd,
          },
        },
        orderBy: {
          checkedAt: "asc",
        },
        select: {
          state: true,
          checkedAt: true,
        },
      },
    },
    orderBy: {
      displayOrder: "asc",
    },
  });
const heartbeatRows = subsystems.map((subsystem) => { 
  const states = Array(bucketCount).fill("no-data");
  for (const sample of subsystem.healthSamples) {
 const elapsedMs = sample.checkedAt.getTime() - windowStart.getTime();
 const bucketIndex =  Math.floor(elapsedMs / bucketDurationMs);
 states[bucketIndex] = HEALTH_STATUS_MAP[sample.state];
}
   return {
      id: subsystem.id,
      code: subsystem.code,
      name: subsystem.name,
    states:states, }
 })
 return{
  robot : robot,
  windowStart : windowStart.toISOString(),
  windowEnd : windowEnd.toISOString(),
  bucketCount : bucketCount,
  bucketDurationMs : bucketDurationMs,
  subsystems :heartbeatRows
 }
 }
 
 

