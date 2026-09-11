import { prisma } from "../config/database.js";
import { Prisma } from "../../generated/prisma/client.ts";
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
const MAX_TELEMETRY_FUTURE_CLOCK_SKEW_MS = 5 * 60 * 1000;
const POSTGRES_SMALLINT_MAX = 32_767;
const MAX_BATTERY_VOLTAGE_V = 999.999;
const MIN_ORIENTATION_DEG = -9_999.999;
const MAX_ORIENTATION_DEG = 9_999.999;
const MIN_ALTITUDE_M = -999_999.99;
const MAX_ALTITUDE_M = 999_999.99;
const MAX_ULTRASONIC_DISTANCE_CM = 99_999.99;
const RFC3339_TIMESTAMP_PATTERN =
  /^(?<year>\d{4})-(?<month>\d{2})-(?<day>\d{2})[Tt](?<hour>\d{2}):(?<minute>\d{2}):(?<second>\d{2})(?:\.\d+)?(?<offset>[Zz]|[+-]\d{2}:\d{2})$/;
const TELEMETRY_DECIMAL_FIELDS = [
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
  "ultrasonicFrontCm",
  "ultrasonicLeftCm",
  "ultrasonicRightCm",
  "ultrasonicRearCm",
];
function decimalToNumber(value) {
  if (value === null) {
    return null;
  }

  return value.toNumber();
}
function parseOptionalNumber(
  value,
  fieldName,
  minimum = null,
  maximum = null,
)  {
  if (value === undefined || value === null) {
    return null;
  }

  if (
    typeof value !== "number" ||
    !Number.isFinite(value)
  ) {
    const error = new Error(
      `${fieldName} must be a valid number.`,
    );
    error.status = 400;
    throw error;
  }
if (
  (minimum !== null && value < minimum) ||
  (maximum !== null && value > maximum)
) {
  const error = new Error(
    `${fieldName} is outside the allowed range.`,
  );
  error.status = 400;
  throw error;
}
  return value;
}
function parseOptionalDecimal(
  value,
  fieldName,
  scale,
  minimum = null,
  maximum = null,
) {
  const parsedValue = parseOptionalNumber(
    value,
    fieldName,
    minimum,
    maximum,
  );

  if (parsedValue === null) {
    return null;
  }

  return new Prisma.Decimal(parsedValue).toDecimalPlaces(
    scale,
    Prisma.Decimal.ROUND_HALF_UP,
  );
}
function parseOptionalInteger(
  value,
  fieldName,
  minimum = null,
  maximum = null,
) {
  const parsedValue = parseOptionalNumber(
    value,
    fieldName,
    minimum,
    maximum,
  );

  if (parsedValue === null) {
    return null;
  }

  if (!Number.isSafeInteger(parsedValue)) {
    const error = new Error(
      `${fieldName} must be an integer.`,
    );
    error.status = 400;
    throw error;
  }

  return parsedValue;
}
function parseOptionalObject(value, fieldName) {
  if (value === undefined || value === null) {
    return {};
  }

  if (
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    const error = new Error(
      `${fieldName} must be an object.`,
    );
    error.status = 400;
    throw error;
  }

  return value;
}
function isValidRfc3339DateTimeParts(timestampMatch) {
  const {
    year,
    month,
    day,
    hour,
    minute,
    second,
    offset,
  } = timestampMatch.groups;
  const numericYear = Number(year);
  const numericMonth = Number(month);
  const numericDay = Number(day);
  const numericHour = Number(hour);
  const numericMinute = Number(minute);
  const numericSecond = Number(second);
  const isLeapYear =
    numericYear % 4 === 0 &&
    (numericYear % 100 !== 0 || numericYear % 400 === 0);
  const daysInMonth = [
    31,
    isLeapYear ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ];

  if (
    numericMonth < 1 ||
    numericMonth > 12 ||
    numericDay < 1 ||
    numericDay > daysInMonth[numericMonth - 1] ||
    numericHour > 23 ||
    numericMinute > 59 ||
    numericSecond > 59
  ) {
    return false;
  }

  if (offset.toUpperCase() === "Z") {
    return true;
  }

  const offsetHour = Number(offset.slice(1, 3));
  const offsetMinute = Number(offset.slice(4, 6));

  return offsetHour <= 23 && offsetMinute <= 59;
}
function areDatesEqual(firstDate, secondDate) {
  return firstDate.getTime() === secondDate.getTime();
}
function areNullableDecimalsEqual(firstDecimal, secondDecimal) {
  if (firstDecimal === null || secondDecimal === null) {
    return firstDecimal === secondDecimal;
  }

  return firstDecimal.equals(secondDecimal);
}
function telemetrySamplesHaveSameMeasurements(
  existingSample,
  requestedSample,
) {
  return (
    existingSample.robotId === requestedSample.robotId &&
    areDatesEqual(
      existingSample.observedAt,
      requestedSample.observedAt,
    ) &&
    existingSample.gpsSatelliteCount ===
      requestedSample.gpsSatelliteCount &&
    TELEMETRY_DECIMAL_FIELDS.every((fieldName) =>
      areNullableDecimalsEqual(
        existingSample[fieldName],
        requestedSample[fieldName],
      ),
    )
  );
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
export async function createRobotTelemetrySample(
  robotId,
  payload,
) {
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
  const error = new Error(
    "Telemetry payload must be an object.",
  );
  error.status = 400;
  throw error;
}
if (
  typeof payload.observedAt !== "string" ||
  payload.observedAt.trim().length === 0
) {
  const error = new Error(
    "observedAt must be an RFC 3339 timestamp with a timezone.",
  );
  error.status = 400;
  throw error;
}
const observedAtMatch = RFC3339_TIMESTAMP_PATTERN.exec(
  payload.observedAt,
);

if (
  !observedAtMatch ||
  !isValidRfc3339DateTimeParts(observedAtMatch)
) {
  const error = new Error(
    "observedAt must be an RFC 3339 timestamp with a timezone.",
  );
  error.status = 400;
  throw error;
}
const observedAt = new Date(payload.observedAt);
if (Number.isNaN(observedAt.getTime())) {
  const error = new Error(
    "observedAt must be a valid date.",
  );
  error.status = 400;
  throw error;
}
if (
  observedAt.getTime() >
  Date.now() + MAX_TELEMETRY_FUTURE_CLOCK_SKEW_MS
) {
  const error = new Error(
    "observedAt cannot be more than 5 minutes in the future.",
  );
  error.status = 400;
  throw error;
}
const ultrasonic = parseOptionalObject(
  payload.ultrasonic,
  "ultrasonic",
);
const ultrasonicFrontCm = parseOptionalDecimal(
  ultrasonic.frontCm,
  "ultrasonic.frontCm",
  2,
  0,
  MAX_ULTRASONIC_DISTANCE_CM,
);

const ultrasonicLeftCm = parseOptionalDecimal(
  ultrasonic.leftCm,
  "ultrasonic.leftCm",
  2,
  0,
  MAX_ULTRASONIC_DISTANCE_CM,
);

const ultrasonicRightCm = parseOptionalDecimal(
  ultrasonic.rightCm,
  "ultrasonic.rightCm",
  2,
  0,
  MAX_ULTRASONIC_DISTANCE_CM,
);

const ultrasonicRearCm = parseOptionalDecimal(
  ultrasonic.rearCm,
  "ultrasonic.rearCm",
  2,
  0,
  MAX_ULTRASONIC_DISTANCE_CM,
);
const robotBattery = parseOptionalObject(
  payload.robotBattery,
  "robotBattery",
);

const robotBatteryPct = parseOptionalDecimal(
  robotBattery.percentage,
  "robotBattery.percentage",
  2,
  0,
  100,
);

const robotBatteryVoltageV = parseOptionalDecimal(
  robotBattery.voltageV,
  "robotBattery.voltageV",
  3,
  0,
  MAX_BATTERY_VOLTAGE_V,
);
const controllerBattery = parseOptionalObject(
  payload.controllerBattery,
  "controllerBattery",
);

const controllerBatteryPct = parseOptionalDecimal(
  controllerBattery.percentage,
  "controllerBattery.percentage",
  2,
  0,
  100,
);

const controllerBatteryVoltageV = parseOptionalDecimal(
  controllerBattery.voltageV,
  "controllerBattery.voltageV",
  3,
  0,
  MAX_BATTERY_VOLTAGE_V,
);
const orientation = parseOptionalObject(
  payload.orientation,
  "orientation",
);

const rollDeg = parseOptionalDecimal(
  orientation.rollDeg,
  "orientation.rollDeg",
  3,
  MIN_ORIENTATION_DEG,
  MAX_ORIENTATION_DEG,
);

const pitchDeg = parseOptionalDecimal(
  orientation.pitchDeg,
  "orientation.pitchDeg",
  3,
  MIN_ORIENTATION_DEG,
  MAX_ORIENTATION_DEG,
);

const yawDeg = parseOptionalDecimal(
  orientation.yawDeg,
  "orientation.yawDeg",
  3,
  MIN_ORIENTATION_DEG,
  MAX_ORIENTATION_DEG,
);
const communication = parseOptionalObject(
  payload.communication,
  "communication",
);

const communicationQualityPct = parseOptionalDecimal(
  communication.qualityPercentage,
  "communication.qualityPercentage",
  2,
  0,
  100,
);

const ai = parseOptionalObject(
  payload.ai,
  "ai",
);

const aiInferenceLoadPct = parseOptionalDecimal(
  ai.inferenceLoadPercentage,
  "ai.inferenceLoadPercentage",
  2,
  0,
  100,
);
const gps = parseOptionalObject(
  payload.gps,
  "gps",
);

const latitude = parseOptionalDecimal(
  gps.latitude,
  "gps.latitude",
  6,
  -90,
  90,
);

const longitude = parseOptionalDecimal(
  gps.longitude,
  "gps.longitude",
  6,
  -180,
  180,
);

const altitudeM = parseOptionalDecimal(
  gps.altitudeM,
  "gps.altitudeM",
  2,
  MIN_ALTITUDE_M,
  MAX_ALTITUDE_M,
);

const gpsSatelliteCount = parseOptionalInteger(
  gps.satelliteCount,
  "gps.satelliteCount",
  0,
  POSTGRES_SMALLINT_MAX,
);
const hasLatitude = latitude !== null;
const hasLongitude = longitude !== null;

if (hasLatitude !== hasLongitude) {
  const error = new Error(
    "gps.latitude and gps.longitude must be provided together.",
  );
  error.status = 400;
  throw error;
}
const measurementValues = [
  robotBatteryPct,
  robotBatteryVoltageV,
  controllerBatteryPct,
  controllerBatteryVoltageV,
  rollDeg,
  pitchDeg,
  yawDeg,
  communicationQualityPct,
  aiInferenceLoadPct,
  latitude,
  longitude,
  altitudeM,
  gpsSatelliteCount,
  ultrasonicFrontCm,
  ultrasonicLeftCm,
  ultrasonicRightCm,
  ultrasonicRearCm,
];
const hasMeasurement = measurementValues.some(
  (value) => value !== null,
);

if (!hasMeasurement) {
  const error = new Error(
    "At least one telemetry measurement is required.",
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
const telemetryData = {
  robotId: robot.id,
  observedAt,
  robotBatteryPct,
  robotBatteryVoltageV,
  controllerBatteryPct,
  controllerBatteryVoltageV,
  rollDeg,
  pitchDeg,
  yawDeg,
  communicationQualityPct,
  aiInferenceLoadPct,
  latitude,
  longitude,
  altitudeM,
  gpsSatelliteCount,
  ultrasonicFrontCm,
  ultrasonicLeftCm,
  ultrasonicRightCm,
  ultrasonicRearCm,
};
const creationResult =
  await prisma.telemetrySample.createMany({
    data: telemetryData,
    skipDuplicates: true,
  });

const savedTelemetrySample =
  await prisma.telemetrySample.findUnique({
    where: {
      robotId_observedAt: {
        robotId: robot.id,
        observedAt,
      },
    },
  });

if (!savedTelemetrySample) {
  const error = new Error(
    "Telemetry sample could not be loaded.",
  );
  error.status = 500;
  throw error;
}

if (
  creationResult.count === 0 &&
  !telemetrySamplesHaveSameMeasurements(
    savedTelemetrySample,
    telemetryData,
  )
) {
  const error = new Error(
    "A telemetry sample already exists at observedAt with different measurements.",
  );
  error.status = 409;
  throw error;
}

return {
  telemetry: formatTelemetrySample(
    savedTelemetrySample,
  ),
  wasCreated: creationResult.count === 1,
};
}
