import { prisma } from "../config/database.js";
import { isUuid } from "../utils/uuid.js";
const TELEMETRY_RANGE_DURATION_MS = {
  "1h": 60 * 60 * 1000,
  "6h": 6 * 60 * 60 * 1000,
  "24h": 24 * 60 * 60 * 1000,
};
const TELEMETRY_DATA_RATE_SECONDS = {
  1: 1,
  5: 5,
  10: 10,
};

const MAX_TELEMETRY_HISTORY_POINTS = 1000;
const DEFAULT_TELEMETRY_PAGE = 1;
const DEFAULT_TELEMETRY_PAGE_SIZE = 50;
const MAX_TELEMETRY_PAGE_SIZE = 100;
function decimalToNumber(value) {
  if (value === null) {
    return null;
  }

  return value.toNumber();
}
function parsePositiveIntegerQueryParameter(
  value,
  defaultValue,
  parameterName,
) {
  if (value === undefined) {
    return defaultValue;
  }
  if (typeof value !== "string" || !/^[1-9]\d*$/.test(value)) {
    const error = new Error(`Invalid ${parameterName}.`);
    error.status = 400;
    throw error;
  }
  const parsedValue = Number(value);

  if (!Number.isSafeInteger(parsedValue)) {
    const error = new Error(`Invalid ${parameterName}.`);
    error.status = 400;
    throw error;
  }

  return parsedValue;
}
function formatTelemetrySample(sample) {
  return {
    id: sample.id,
    observedAt: sample.observedAt.toISOString(),
    receivedAt: sample.receivedAt.toISOString(),
    orientation: {
      rollDeg: decimalToNumber(sample.rollDeg),
      pitchDeg: decimalToNumber(sample.pitchDeg),
      yawDeg: decimalToNumber(sample.yawDeg),
    },
    robotBattery: {
      percentage: decimalToNumber(sample.robotBatteryPct),
      voltageV: decimalToNumber(sample.robotBatteryVoltageV),
    },
    controllerBattery: {
      percentage: decimalToNumber(sample.controllerBatteryPct),
      voltageV: decimalToNumber(sample.controllerBatteryVoltageV),
    },
    communication: {
      qualityPercentage: decimalToNumber(sample.communicationQualityPct),
    },
    ai: {
      inferenceLoadPercentage: decimalToNumber(sample.aiInferenceLoadPct),
    },
    gps: {
  latitude: decimalToNumber(sample.latitude),
  longitude: decimalToNumber(sample.longitude),
  altitudeM: decimalToNumber(sample.altitudeM),
  satelliteCount: sample.gpsSatelliteCount,
},
ultrasonic: {
  frontCm: decimalToNumber(sample.ultrasonicFrontCm),
  leftCm: decimalToNumber(sample.ultrasonicLeftCm),
  rightCm: decimalToNumber(sample.ultrasonicRightCm),
  rearCm: decimalToNumber(sample.ultrasonicRearCm),
},
  };
}
async function getBucketedTelemetrySamples(
  robotId,
  windowStart,
  windowEnd,
  bucketSeconds,
) {
  return prisma.$queryRaw`
  SELECT DISTINCT ON ("bucketIndex")
    "id",
    "observedAt",
    "receivedAt",
    "robotBatteryPct",
"robotBatteryVoltageV",
"controllerBatteryPct",
"controllerBatteryVoltageV",
"rollDeg",
"pitchDeg",
"yawDeg",
"communicationQualityPct",
"aiInferenceLoadPct",
"latitude",
"longitude",
"altitudeM",
"gpsSatelliteCount",
"ultrasonicFrontCm",
"ultrasonicLeftCm",
"ultrasonicRightCm",
"ultrasonicRearCm",
    "sourceSampleCount"
  FROM (
    SELECT
      "id",
      "observed_at" AS "observedAt",
      "received_at" AS "receivedAt",
      "robot_battery_pct" AS "robotBatteryPct",
"robot_battery_voltage_v" AS "robotBatteryVoltageV",
"controller_battery_pct" AS "controllerBatteryPct",
"controller_battery_voltage_v" AS "controllerBatteryVoltageV",
"roll_deg" AS "rollDeg",
"pitch_deg" AS "pitchDeg",
"yaw_deg" AS "yawDeg",
"communication_quality_pct" AS "communicationQualityPct",
"ai_inference_load_pct" AS "aiInferenceLoadPct",
"latitude",
"longitude",
"altitude_m" AS "altitudeM",
"gps_satellite_count" AS "gpsSatelliteCount",
"ultrasonic_front_cm" AS "ultrasonicFrontCm",
"ultrasonic_left_cm" AS "ultrasonicLeftCm",
"ultrasonic_right_cm" AS "ultrasonicRightCm",
"ultrasonic_rear_cm" AS "ultrasonicRearCm",
      FLOOR(
  EXTRACT(EPOCH FROM "observed_at") /
  ${bucketSeconds}
)::BIGINT AS "bucketIndex",
      COUNT(*) OVER()::INTEGER AS "sourceSampleCount"
    FROM "telemetry_samples"
    WHERE "robot_id" = ${robotId}::UUID
      AND "observed_at" >= ${windowStart}
      AND "observed_at" < ${windowEnd}
  ) AS "candidates"
  ORDER BY "bucketIndex" ASC, "observedAt" DESC
`;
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
      robotBatteryPct: true,
      robotBatteryVoltageV: true,
      controllerBatteryPct: true,
      controllerBatteryVoltageV: true,
      rollDeg: true,
      pitchDeg: true,
      yawDeg: true,
      communicationQualityPct: true,
      aiInferenceLoadPct: true,
      latitude: true,
      longitude: true,
      altitudeM: true,
      gpsSatelliteCount: true,
    },
  });
  if (!latestTelemetry) {
    return {
      telemetry: null,
    };
  }
  
    
      return {
  telemetry: formatTelemetrySample(latestTelemetry),
      };
  
}
export async function getRobotTelemetryHistory(
  robotId,
  range = "1h",
  rate = "1",
) {
  if (!isUuid(robotId)) {
    const error = new Error("Invalid robot ID.");
    error.status = 400;
    throw error;
  }
  if (!Object.hasOwn(TELEMETRY_RANGE_DURATION_MS, range)) {
    const error = new Error("Invalid telemetry range.");
    error.status = 400;
    throw error;
  }
  if (!Object.hasOwn(TELEMETRY_DATA_RATE_SECONDS, rate)) {
    const error = new Error("Invalid telemetry data rate.");
    error.status = 400;
    throw error;
  }

  const requestedRateSeconds = TELEMETRY_DATA_RATE_SECONDS[rate];

  const rangeDurationMs = TELEMETRY_RANGE_DURATION_MS[range];
  const rangeDurationSeconds = rangeDurationMs / 1000;

  const minimumBucketSeconds = Math.ceil(
    rangeDurationSeconds / MAX_TELEMETRY_HISTORY_POINTS,
  );

  const effectiveBucketSeconds = Math.max(
    requestedRateSeconds,
    minimumBucketSeconds,
  );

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

  const windowEnd = new Date();
  const windowStart = new Date(windowEnd.getTime() - rangeDurationMs);
  const telemetrySamples = await getBucketedTelemetrySamples(
    robot.id,
    windowStart,
    windowEnd,
    effectiveBucketSeconds,
  );
  const sourceSampleCount = telemetrySamples[0]?.sourceSampleCount ?? 0;
  const formattedSamples = telemetrySamples.map((sample) => 
    formatTelemetrySample(sample),
  );
  return {
    range,
    requestedRateSeconds,
    effectiveBucketSeconds,
    windowStart: windowStart.toISOString(),
    windowEnd: windowEnd.toISOString(),
    sourceSampleCount,
    pointCount: formattedSamples.length,
    samples: formattedSamples,
  };
}
export async function getRobotTelemetrySamples(
  robotId,
  range = "1h",
  page,
  pageSize,
) {
 if (!isUuid(robotId)) {
    const error = new Error("Invalid robot ID.");
    error.status = 400;
    throw error;
  }
   if (!Object.hasOwn(TELEMETRY_RANGE_DURATION_MS,range)) {
    const error = new Error("Invalid TELEMETRY range");
    error.status = 400;
    throw error;
  }
  const parsedPage = parsePositiveIntegerQueryParameter(
  page,
  DEFAULT_TELEMETRY_PAGE,
  "page",
);

const parsedPageSize = parsePositiveIntegerQueryParameter(
  pageSize,
  DEFAULT_TELEMETRY_PAGE_SIZE,
  "pageSize",
);
if (parsedPageSize > MAX_TELEMETRY_PAGE_SIZE) {
  const error = new Error(
    `pageSize cannot exceed ${MAX_TELEMETRY_PAGE_SIZE}.`,
  );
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
const rangeDurationMs = TELEMETRY_RANGE_DURATION_MS[range];

const windowEnd = new Date();

const windowStart = new Date(
  windowEnd.getTime() - rangeDurationMs,
);

const skip = (parsedPage - 1) * parsedPageSize;
const telemetryWhere = {
  robotId: robot.id,
  observedAt: {
    gte: windowStart,
    lt: windowEnd,
  },
};
if (!Number.isSafeInteger(skip)) {
  const error = new Error("Invalid page.");
  error.status = 400;
  throw error;
}
const [totalCount, telemetrySamples] = await prisma.$transaction([
  prisma.telemetrySample.count({
    where: telemetryWhere,
  }),
  

  prisma.telemetrySample.findMany({
    where: telemetryWhere,
    orderBy: [
      {
        observedAt: "desc",
      },
      {
        id: "desc",
      },
    ],
    skip,
    take: parsedPageSize,
  }),
]);
const formattedSamples = telemetrySamples.map((sample) =>
  formatTelemetrySample(sample),
);

const totalPages = Math.ceil(
  totalCount / parsedPageSize,
);
return {
  range,
  windowStart: windowStart.toISOString(),
  windowEnd: windowEnd.toISOString(),
  page: parsedPage,
  pageSize: parsedPageSize,
  totalCount,
  totalPages,
  samples: formattedSamples,
};
}