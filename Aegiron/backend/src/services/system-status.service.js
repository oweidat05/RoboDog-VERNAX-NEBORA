import { prisma } from "../config/database.js";
import { isUuid } from "../utils/uuid.js";
import { parseRfc3339Timestamp } from "../utils/timestamp.js";
import { SUBSYSTEM_STATUS_MAX_AGE_MS } from "../config/system-status.js";
import {
  evaluateSubsystemHealth,
  HEALTH_STATUS_MAP,
} from "../utils/subsystem-health.js";
const HEALTH_STATE_INPUT_MAP = {
  online: "ONLINE",
  degraded: "DEGRADED",
  offline: "OFFLINE",
  "no-data": "NO_DATA",
};
const EVENT_TYPE_MAP = {
  RECOVERY: "recovery",
  DEGRADED: "degraded",
  OFFLINE: "offline",
  NO_DATA: "no-data",
};
const POSTGRES_INTEGER_MAX = 2_147_483_647;
const MAX_FUTURE_CLOCK_SKEW_MS = 5 * 60 * 1000;
function parseOptionalNonnegativeInteger(value, fieldName) {
  if (value === undefined || value === null) {
    return null;
  }

  if (
    !Number.isSafeInteger(value) ||
    value < 0 ||
    value > POSTGRES_INTEGER_MAX
  ) {
    const error = new Error(
      `${fieldName} must be an integer between 0 and ${POSTGRES_INTEGER_MAX}.`,
    );
    error.status = 400;
    throw error;
  }

  return value;
}
function areNullableDatesEqual(firstDate, secondDate) {
  if (firstDate === null || secondDate === null) {
    return firstDate === secondDate;
  }

  return firstDate.getTime() === secondDate.getTime();
}
function formatSystemStatusSnapshotResponse({
  robot,
  monitorRun,
  checkedAt,
  subsystemStatuses,
  healthSampleCount,
  eventCount,
  wasCreated,
}) {
  return {
    robot,
    snapshot: {
      id: monitorRun.id,
      status: monitorRun.status.toLowerCase(),
      checkedAt: checkedAt.toISOString(),
      startedAt: monitorRun.startedAt.toISOString(),
      completedAt: monitorRun.completedAt?.toISOString() ?? null,
      healthSampleCount,
      eventCount,
    },
    subsystems: subsystemStatuses.map((subsystemStatus) => {
      return {
        id: subsystemStatus.subsystemId,
        code: subsystemStatus.code,
        name: subsystemStatus.name,
        status: HEALTH_STATUS_MAP[subsystemStatus.state],
        checkedAt: subsystemStatus.checkedAt.toISOString(),
        lastHeartbeatAt: subsystemStatus.lastHeartbeatAt?.toISOString() ?? null,
        latencyMs: subsystemStatus.latencyMs,
        uptimeSeconds: subsystemStatus.uptimeSeconds,
      };
    }),
    wasCreated,
  };
}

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
          monitorRun: {
            select: {
              startedAt: true,
              completedAt: true,
            },
          },
        },
      },
    },
    orderBy: {
      displayOrder: "asc",
    },
  });
  const evaluatedAt = new Date();
  const formattedSubsystems = subsystems.map((subsystem) => {
    const latestHealthSample = subsystem.healthSamples[0] ?? null;

    return {
      id: subsystem.id,
      code: subsystem.code,
      name: subsystem.name,
      description: subsystem.description,
      isCritical: subsystem.isCritical,
      ...evaluateSubsystemHealth(latestHealthSample, evaluatedAt.getTime()),
      checkedAt: latestHealthSample?.checkedAt ?? null,
      receivedAt:
        latestHealthSample?.monitorRun?.completedAt ??
        latestHealthSample?.monitorRun?.startedAt ??
        null,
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
    freshness: {
      evaluatedAt: evaluatedAt.toISOString(),
      staleAfterMs: SUBSYSTEM_STATUS_MAX_AGE_MS,
    },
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
  const windowStart = new Date(
    windowEnd.getTime() - bucketCount * bucketDurationMs,
  );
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
          lastHeartbeatAt: true,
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
      const bucketIndex = Math.floor(elapsedMs / bucketDurationMs);
      // Evaluate historical evidence at its own observation time, not today.
      states[bucketIndex] = evaluateSubsystemHealth(
        sample,
        sample.checkedAt.getTime(),
      ).status;
    }
    return {
      id: subsystem.id,
      code: subsystem.code,
      name: subsystem.name,
      states: states,
    };
  });
  return {
    robot: robot,
    windowStart: windowStart.toISOString(),
    windowEnd: windowEnd.toISOString(),
    bucketCount: bucketCount,
    bucketDurationMs: bucketDurationMs,
    subsystems: heartbeatRows,
  };
}
export async function createRobotSystemStatusSnapshot(
  robotId,
  payload,
  { databaseClient = prisma, statementTimeoutMs } = {},
) {
  if (statementTimeoutMs !== undefined &&
      (!Number.isSafeInteger(statementTimeoutMs) || statementTimeoutMs < 1 || statementTimeoutMs > POSTGRES_INTEGER_MAX)) {
    throw new Error("Snapshot statementTimeoutMs must be a positive PostgreSQL integer.");
  }
  if (!isUuid(robotId)) {
    const error = new Error("Invalid robot ID.");
    error.status = 400;
    throw error;
  }

  if (
    payload === null ||
    typeof payload !== "object" ||
    Array.isArray(payload)
  ) {
    const error = new Error("System status payload must be an object.");
    error.status = 400;
    throw error;
  }
  const checkedAt = parseRfc3339Timestamp(payload.checkedAt, "checkedAt");
  const latestAllowedCheckedAt = Date.now() + MAX_FUTURE_CLOCK_SKEW_MS;

  if (checkedAt.getTime() > latestAllowedCheckedAt) {
    const error = new Error(
      "checkedAt cannot be more than 5 minutes in the future.",
    );
    error.status = 400;
    throw error;
  }
  if (!Array.isArray(payload.subsystems) || payload.subsystems.length === 0) {
    const error = new Error("subsystems must be a non-empty array.");
    error.status = 400;
    throw error;
  }

  const subsystemInputs = payload.subsystems;
  const parsedSubsystemInputs = subsystemInputs.map((subsystemInput, index) => {
    if (
      subsystemInput === null ||
      typeof subsystemInput !== "object" ||
      Array.isArray(subsystemInput)
    ) {
      const error = new Error(`subsystems[${index}] must be an object.`);
      error.status = 400;
      throw error;
    }

    const { code, state } = subsystemInput;

    if (
      typeof code !== "string" ||
      code.length > 50 ||
      !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(code)
    ) {
      const error = new Error(`subsystems[${index}].code is invalid.`);
      error.status = 400;
      throw error;
    }

    if (
      typeof state !== "string" ||
      !Object.hasOwn(HEALTH_STATE_INPUT_MAP, state)
    ) {
      const error = new Error(`subsystems[${index}].state is invalid.`);
      error.status = 400;
      throw error;
    }
    let lastHeartbeatAt = null;

    if (
      subsystemInput.lastHeartbeatAt !== undefined &&
      subsystemInput.lastHeartbeatAt !== null
    ) {
      lastHeartbeatAt = parseRfc3339Timestamp(
        subsystemInput.lastHeartbeatAt,
        `subsystems[${index}].lastHeartbeatAt`,
      );

      if (lastHeartbeatAt > checkedAt) {
        const error = new Error(
          `subsystems[${index}].lastHeartbeatAt cannot be after checkedAt.`,
        );
        error.status = 400;
        throw error;
      }
    }
    const latencyMs = parseOptionalNonnegativeInteger(
      subsystemInput.latencyMs,
      `subsystems[${index}].latencyMs`,
    );

    const uptimeSeconds = parseOptionalNonnegativeInteger(
      subsystemInput.uptimeSeconds,
      `subsystems[${index}].uptimeSeconds`,
    );
    return {
      code,
      state: HEALTH_STATE_INPUT_MAP[state],
      lastHeartbeatAt,
      latencyMs,
      uptimeSeconds,
    };
  });
  const subsystemCodes = parsedSubsystemInputs.map(
    (subsystemInput) => subsystemInput.code,
  );

  const uniqueSubsystemCodes = new Set(subsystemCodes);

  if (uniqueSubsystemCodes.size !== subsystemCodes.length) {
    const error = new Error(
      "Subsystem codes must be unique within a snapshot.",
    );
    error.status = 400;
    throw error;
  }
  return databaseClient.$transaction(
    async (snapshotTransaction) => {
      // Internal monitor calls bound SQL itself; Prisma's transaction timeout
      // alone cannot cancel a query waiting for the snapshot advisory lock.
      if (statementTimeoutMs !== undefined) {
        await snapshotTransaction.$queryRaw`SELECT set_config('statement_timeout', ${String(statementTimeoutMs)}, true)`;
      }
      await snapshotTransaction.$queryRaw`
      SELECT pg_advisory_xact_lock(
        71401,
        1
      )::text AS lock_result
    `;
      const robot = await snapshotTransaction.robot.findUnique({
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
      const databaseSubsystems = await snapshotTransaction.subsystem.findMany({
        where: {
          code: {
            in: subsystemCodes,
          },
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
            orderBy: {
              checkedAt: "desc",
            },
            take: 1,
            select: {
              state: true,
              checkedAt: true,
            },
          },
        },
      });
      if (databaseSubsystems.length !== subsystemCodes.length) {
        const error = new Error(
          "One or more subsystems are unknown or inactive.",
        );
        error.status = 400;
        throw error;
      }
      const databaseSubsystemByCode = new Map(
        databaseSubsystems.map((subsystem) => [subsystem.code, subsystem]),
      );
      const requestedSubsystemIds = databaseSubsystems.map(
        (subsystem) => subsystem.id,
      );

      const existingHealthSamplesAtCheckedAt =
        await snapshotTransaction.subsystemHealthSample.findMany({
          where: {
            subsystemId: {
              in: requestedSubsystemIds,
            },
            checkedAt,
          },
          select: {
            subsystemId: true,
            monitorRunId: true,
            state: true,
            checkedAt: true,
            lastHeartbeatAt: true,
            latencyMs: true,
            uptimeSeconds: true,
          },
        });
      const existingHealthSampleBySubsystemId = new Map(
        existingHealthSamplesAtCheckedAt.map((healthSample) => {
          return [healthSample.subsystemId, healthSample];
        }),
      );
      const preparedSubsystemStatuses = parsedSubsystemInputs.map(
        (subsystemInput) => {
          const databaseSubsystem = databaseSubsystemByCode.get(
            subsystemInput.code,
          );

          const previousHealthSample =
            databaseSubsystem.healthSamples[0] ?? null;

          return {
            subsystemId: databaseSubsystem.id,
            code: databaseSubsystem.code,
            name: databaseSubsystem.name,
            previousState: previousHealthSample?.state ?? null,
            previousCheckedAt: previousHealthSample?.checkedAt ?? null,
            state: subsystemInput.state,
            checkedAt,
            lastHeartbeatAt: subsystemInput.lastHeartbeatAt,
            latencyMs: subsystemInput.latencyMs,
            uptimeSeconds: subsystemInput.uptimeSeconds,
          };
        },
      );
      const hasExistingHealthSamples =
        existingHealthSamplesAtCheckedAt.length > 0;

      if (
        hasExistingHealthSamples &&
        existingHealthSamplesAtCheckedAt.length !==
          preparedSubsystemStatuses.length
      ) {
        const error = new Error(
          "The snapshot partially overlaps existing data at checkedAt.",
        );
        error.status = 409;
        throw error;
      }
      const hasConflictingExistingHealthSample =
        hasExistingHealthSamples &&
        preparedSubsystemStatuses.some((subsystemStatus) => {
          const existingHealthSample = existingHealthSampleBySubsystemId.get(
            subsystemStatus.subsystemId,
          );

          if (!existingHealthSample) {
            return true;
          }

          return (
            existingHealthSample.state !== subsystemStatus.state ||
            !areNullableDatesEqual(
              existingHealthSample.lastHeartbeatAt,
              subsystemStatus.lastHeartbeatAt,
            ) ||
            existingHealthSample.latencyMs !== subsystemStatus.latencyMs ||
            existingHealthSample.uptimeSeconds !== subsystemStatus.uptimeSeconds
          );
        });

      if (hasConflictingExistingHealthSample) {
        const error = new Error(
          "A system-status snapshot already exists at checkedAt with different data.",
        );
        error.status = 409;
        throw error;
      }
      const existingMonitorRunIds = new Set(
        existingHealthSamplesAtCheckedAt.map(
          (healthSample) => healthSample.monitorRunId,
        ),
      );

      if (hasExistingHealthSamples && existingMonitorRunIds.size !== 1) {
        const error = new Error(
          "Existing health samples do not belong to one monitor run.",
        );
        error.status = 409;
        throw error;
      }

      const existingMonitorRunId = hasExistingHealthSamples
        ? existingHealthSamplesAtCheckedAt[0].monitorRunId
        : null;
      if (existingMonitorRunId !== null) {
        const existingMonitorRun =
          await snapshotTransaction.monitorRun.findUnique({
            where: {
              id: existingMonitorRunId,
            },
            select: {
              id: true,
              status: true,
              startedAt: true,
              completedAt: true,
              _count: {
                select: {
                  healthSamples: true,
                  events: true,
                },
              },
            },
          });

        if (
          !existingMonitorRun ||
          existingMonitorRun.status !== "COMPLETED" ||
          existingMonitorRun.completedAt === null ||
          existingMonitorRun._count.healthSamples !==
            preparedSubsystemStatuses.length
        ) {
          const error = new Error(
            "The existing snapshot is incomplete or inconsistent.",
          );
          error.status = 409;
          throw error;
        }

        return formatSystemStatusSnapshotResponse({
          robot,
          monitorRun: existingMonitorRun,
          checkedAt,
          subsystemStatuses: preparedSubsystemStatuses,
          healthSampleCount: existingMonitorRun._count.healthSamples,
          eventCount: existingMonitorRun._count.events,
          wasCreated: false,
        });
      }
      const staleSubsystemStatus = preparedSubsystemStatuses.find(
        (subsystemStatus) => {
          return (
            subsystemStatus.previousCheckedAt !== null &&
            checkedAt.getTime() < subsystemStatus.previousCheckedAt.getTime()
          );
        },
      );

      if (staleSubsystemStatus) {
        const error = new Error(
          `Snapshot for ${staleSubsystemStatus.code} is older than its latest status.`,
        );
        error.status = 409;
        throw error;
      }
      const healthSampleRows = preparedSubsystemStatuses
        .map((subsystemStatus) => {
          return {
            subsystemId: subsystemStatus.subsystemId,
            state: subsystemStatus.state,
            checkedAt: subsystemStatus.checkedAt,
            lastHeartbeatAt: subsystemStatus.lastHeartbeatAt,
            latencyMs: subsystemStatus.latencyMs,
            uptimeSeconds: subsystemStatus.uptimeSeconds,
          };
        })
        .sort((firstRow, secondRow) => {
          return firstRow.subsystemId.localeCompare(secondRow.subsystemId);
        });
      const eventSubsystemStatuses = preparedSubsystemStatuses.filter(
        (subsystemStatus) => {
          if (subsystemStatus.previousState === subsystemStatus.state) {
            return false;
          }

          if (
            subsystemStatus.previousState === null &&
            subsystemStatus.state === "ONLINE"
          ) {
            return false;
          }

          return true;
        },
      );
      const systemEventRows = eventSubsystemStatuses.map((subsystemStatus) => {
        const isRecovery = subsystemStatus.state === "ONLINE";

        const eventType = isRecovery ? "RECOVERY" : subsystemStatus.state;

        const stateLabel = subsystemStatus.state
          .toLowerCase()
          .replace("_", " ");

        return {
          subsystemId: subsystemStatus.subsystemId,
          type: eventType,
          title: isRecovery
            ? `${subsystemStatus.name} recovered`
            : `${subsystemStatus.name} ${stateLabel}`,
          description: isRecovery
            ? `${subsystemStatus.name} returned to online status.`
            : `${subsystemStatus.name} reported ${stateLabel} status.`,
          occurredAt: subsystemStatus.checkedAt,
        };
      });
      const monitorRun = await snapshotTransaction.monitorRun.create({
        data: {
          status: "RUNNING",
        },
        select: {
          id: true,
          status: true,
          startedAt: true,
        },
      });

      const healthSamplesResult =
        await snapshotTransaction.subsystemHealthSample.createMany({
          data: healthSampleRows.map((healthSampleRow) => {
            return {
              ...healthSampleRow,
              monitorRunId: monitorRun.id,
            };
          }),
        });

      let systemEventCount = 0;

      if (systemEventRows.length > 0) {
        const systemEventsResult =
          await snapshotTransaction.systemEvent.createMany({
            data: systemEventRows.map((systemEventRow) => {
              return {
                ...systemEventRow,
                monitorRunId: monitorRun.id,
              };
            }),
          });

        systemEventCount = systemEventsResult.count;
      }

      const completedMonitorRun = await snapshotTransaction.monitorRun.update({
        where: {
          id: monitorRun.id,
        },
        data: {
          status: "COMPLETED",
          completedAt: new Date(),
        },
        select: {
          id: true,
          status: true,
          startedAt: true,
          completedAt: true,
        },
      });

      return formatSystemStatusSnapshotResponse({
        robot,
        monitorRun: completedMonitorRun,
        checkedAt,
        subsystemStatuses: preparedSubsystemStatuses,
        healthSampleCount: healthSamplesResult.count,
        eventCount: systemEventCount,
        wasCreated: true,
      });
    },
    {
      timeout: 10_000,
    },
  );
}
