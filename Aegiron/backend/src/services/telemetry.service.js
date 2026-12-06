import { prisma } from "../config/database.js";
import { Prisma } from "../../generated/prisma/client.ts";
import { isUuid } from "../utils/uuid.js";
import { parseRfc3339Timestamp } from "../utils/timestamp.js";
import {
  buildLatestTelemetryReadQuery,
  buildTelemetryHistoryReadQuery,
  formatTelemetryReadRow,
  TELEMETRY_READING_MAX_AGE_MS as TELEMETRY_STALE_AFTER_MS,
} from "./telemetry-read.service.js";
import {
  encodeTelemetrySnapshot,
  decodeTelemetrySnapshot,
} from "../utils/telemetry-pagination.js";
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
const POSTGRES_INTEGER_MAX = 2_147_483_647;
const MAX_BATTERY_VOLTAGE_V = 999.999;
const MIN_ORIENTATION_DEG = -9_999.999;
const MAX_ORIENTATION_DEG = 9_999.999;
const MIN_ALTITUDE_M = -999_999.99;
const MAX_ALTITUDE_M = 999_999.99;
const MAX_ULTRASONIC_DISTANCE_CM = 99_999.99;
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
  "robotTemperatureC",
  "aiProcessingTimeMs",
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
function parseOptionalText(value, fieldName, maximumLength) {
  if (value === undefined || value === null) return null;
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.trim().length > maximumLength ||
    /[\u0000-\u001f\u007f]/.test(value)
  ) {
    const error = new Error(`${fieldName} must be a non-empty string of at most ${maximumLength} characters.`);
    error.status = 400;
    throw error;
  }
  return value.trim();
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
    existingSample.robotCurrentMode === requestedSample.robotCurrentMode &&
    existingSample.aiInferenceEngine === requestedSample.aiInferenceEngine &&
    existingSample.aiObjectsDetected === requestedSample.aiObjectsDetected &&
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
      inferenceEngine: sample.aiInferenceEngine,
      processingTimeMs: decimalToNumber(sample.aiProcessingTimeMs),
      objectsDetected: sample.aiObjectsDetected,
    },
    robotState: {
      currentMode: sample.robotCurrentMode,
      temperatureC: decimalToNumber(sample.robotTemperatureC),
    },
    gps: {
  latitude: decimalToNumber(sample.latitude),
  longitude: decimalToNumber(sample.longitude),
  altitudeM: decimalToNumber(sample.altitudeM),
  satelliteCount: sample.gpsSatelliteCount,
},
distanceSensors: {
  frontCm: decimalToNumber(sample.ultrasonicFrontCm),
  leftCm: decimalToNumber(sample.ultrasonicLeftCm),
  rightCm: decimalToNumber(sample.ultrasonicRightCm),
  rearCm: decimalToNumber(sample.ultrasonicRearCm),
},
  };
}
export async function getLatestRobotTelemetry(robotId) {
  if (!isUuid(robotId)) {
    const error = new Error("Invalid robot ID.");
    error.status = 400;
    throw error;
  }
  const robot = await prisma.robot.findUnique({
    where: { id: robotId },
    select: { id: true },
  });
  if (!robot) {
    const error = new Error("Robot not found.");
    error.status = 404;
    throw error;
  }
  const rows = await prisma.$queryRaw(buildLatestTelemetryReadQuery(robot.id));
  const evaluatedAt = new Date();
  return {
    telemetry: rows[0]
      ? formatTelemetryReadRow(rows[0], {
          evaluatedAt,
          staleAfterMs: TELEMETRY_STALE_AFTER_MS,
        })
      : null,
    freshness: {
      evaluatedAt: evaluatedAt.toISOString(),
      staleAfterMs: TELEMETRY_STALE_AFTER_MS,
    },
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
  const telemetrySamples = await prisma.$queryRaw(buildTelemetryHistoryReadQuery(
    robot.id,
    windowStart,
    windowEnd,
    effectiveBucketSeconds,
  ));
  const sourceSampleCount = telemetrySamples[0]?.sourceSampleCount ?? 0;
  const formattedSamples = telemetrySamples.map((sample) => 
    formatTelemetryReadRow(sample),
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
// Writers and first-page readers share this gate before a telemetry ID is allocated.
async function lockRobotTelemetry(transaction, robotId) {
  const robots = await transaction.$queryRaw`
    SELECT "id" FROM "robots" WHERE "id" = ${robotId}::UUID FOR NO KEY UPDATE
  `;
  if (!robots[0]) {
    const error = new Error("Robot not found.");
    error.status = 404;
    throw error;
  }
  return robots[0];
}

export async function getRobotTelemetrySamples(
  robotId,
  range = "1h",
  page,
  pageSize,
  snapshot,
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
  const parsedPage = parsePositiveIntegerQueryParameter(page, DEFAULT_TELEMETRY_PAGE, "page");
  const parsedPageSize = parsePositiveIntegerQueryParameter(pageSize, DEFAULT_TELEMETRY_PAGE_SIZE, "pageSize");
  if (parsedPageSize > MAX_TELEMETRY_PAGE_SIZE) {
    const error = new Error(`pageSize cannot exceed ${MAX_TELEMETRY_PAGE_SIZE}.`);
    error.status = 400;
    throw error;
  }
  const skip = (parsedPage - 1) * parsedPageSize;
  if (!Number.isSafeInteger(skip)) {
    const error = new Error("Invalid page.");
    error.status = 400;
    throw error;
  }
  const previousSnapshot = snapshot === undefined
    ? null
    : decodeTelemetrySnapshot(snapshot, { robotId, range });
  if (parsedPage > 1 && previousSnapshot === null) {
    const error = new Error("Use the snapshot returned by page 1 to request another page.");
    error.status = 400;
    throw error;
  }

  return prisma.$transaction(async (transaction) => {
    let windowEnd;
    let highWaterId;
    if (previousSnapshot === null) {
      await lockRobotTelemetry(transaction, robotId);
      const newestId = await transaction.telemetrySample.findFirst({
        where: { robotId },
        orderBy: { id: "desc" },
        select: { id: true },
      });
      highWaterId = newestId?.id ?? 0;
      windowEnd = new Date();
    } else {
      const robot = await transaction.robot.findUnique({
        where: { id: robotId }, select: { id: true },
      });
      if (!robot) {
        const error = new Error("Robot not found.");
        error.status = 404;
        throw error;
      }
      ({ windowEnd, highWaterId } = previousSnapshot);
    }
    const windowStart = new Date(windowEnd.getTime() - TELEMETRY_RANGE_DURATION_MS[range]);
    const where = {
      robotId,
      observedAt: { gte: windowStart, lt: windowEnd },
      id: { lte: highWaterId },
    };
    const totalCount = await transaction.telemetrySample.count({ where });
    const rows = await transaction.telemetrySample.findMany({
      where,
      orderBy: [{ observedAt: "desc" }, { id: "desc" }],
      skip,
      take: parsedPageSize,
    });
    return {
      range,
      windowStart: windowStart.toISOString(),
      windowEnd: windowEnd.toISOString(),
      snapshot: snapshot ?? encodeTelemetrySnapshot({ robotId, range, windowEnd, highWaterId }),
      page: parsedPage,
      pageSize: parsedPageSize,
      totalCount,
      totalPages: Math.ceil(totalCount / parsedPageSize),
      samples: rows.map(formatTelemetrySample),
    };
  }, {
    // After waiting for a writer, the first view must see that writer's commit.
    isolationLevel: previousSnapshot === null ? "ReadCommitted" : "RepeatableRead",
    timeout: 10_000,
  });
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
const { source, messageId } = payload;

const allowedSources = ["esp32", "slam-laptop", "ai-worker"];

if (typeof source !== "string" || !allowedSources.includes(source)) {
  const error = new Error("Invalid telemetry source.");
  error.status = 400;
  throw error;
}

if (
  typeof messageId !== "string" ||
  !/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(messageId)
) {
  const error = new Error("Invalid telemetry message ID.");
  error.status = 400;
  throw error;
}
const data = payload.data;

if (
  data === null ||
  typeof data !== "object" ||
  Array.isArray(data)
) {
  const error = new Error("Telemetry data must be an object.");
  error.status = 400;
  throw error;
}
const observedAt = parseRfc3339Timestamp(
  payload.observedAt,
  "observedAt",
);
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
const distanceSensors = parseOptionalObject(
  data.distanceSensors,
  "data.distanceSensors",
);
const ultrasonicFrontCm = parseOptionalDecimal(
  distanceSensors.frontCm,
  "data.distanceSensors.frontCm",
  2,
  0,
  MAX_ULTRASONIC_DISTANCE_CM,
);

const ultrasonicLeftCm = parseOptionalDecimal(
  distanceSensors.leftCm,
  "data.distanceSensors.leftCm",
  2,
  0,
  MAX_ULTRASONIC_DISTANCE_CM,
);

const ultrasonicRightCm = parseOptionalDecimal(
  distanceSensors.rightCm,
  "data.distanceSensors.rightCm",
  2,
  0,
  MAX_ULTRASONIC_DISTANCE_CM,
);

const ultrasonicRearCm = parseOptionalDecimal(
  distanceSensors.rearCm,
  "data.distanceSensors.rearCm",
  2,
  0,
  MAX_ULTRASONIC_DISTANCE_CM,
);
const robotBattery = parseOptionalObject(
  data.robotBattery,
  "data.robotBattery",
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
  	data.controllerBattery,
  "data.controllerBattery",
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
  data.orientation,
  "data.orientation",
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
  data.communication,
  "data.communication",
);

const communicationQualityPct = parseOptionalDecimal(
  communication.qualityPercentage,
  "communication.qualityPercentage",
  2,
  0,
  100,
);

const ai = parseOptionalObject(
  	data.ai,
  "data.ai",
);

const aiInferenceLoadPct = parseOptionalDecimal(
  ai.inferenceLoadPercentage,
  "ai.inferenceLoadPercentage",
  2,
  0,
  100,
);
const robotState = parseOptionalObject(data.robotState, "data.robotState");
const robotCurrentMode = parseOptionalText(robotState.currentMode, "robotState.currentMode", 50);
const robotTemperatureC = parseOptionalDecimal(
  robotState.temperatureC, "robotState.temperatureC", 2, -273.15, 9999.99,
);
if ((robotCurrentMode !== null || robotTemperatureC !== null) && source !== "esp32") {
  const error = new Error("Robot state measurements require the esp32 telemetry source.");
  error.status = 400;
  throw error;
}
const aiInferenceEngine = parseOptionalText(ai.inferenceEngine, "ai.inferenceEngine", 100);
const aiProcessingTimeMs = parseOptionalDecimal(
  ai.processingTimeMs, "ai.processingTimeMs", 3, 0, 9_999_999.999,
);
const aiObjectsDetected = parseOptionalInteger(
  ai.objectsDetected, "ai.objectsDetected", 0, POSTGRES_INTEGER_MAX,
);
const frameMeasurements = [aiInferenceEngine, aiProcessingTimeMs, aiObjectsDetected];
if (frameMeasurements.some((value) => value !== null)) {
  if (source !== "ai-worker") {
    const error = new Error("AI frame measurements require the ai-worker telemetry source.");
    error.status = 400;
    throw error;
  }
  if (frameMeasurements.some((value) => value === null)) {
    const error = new Error("ai.inferenceEngine, ai.processingTimeMs and ai.objectsDetected must be provided together.");
    error.status = 400;
    throw error;
  }
}
const gps = parseOptionalObject(
  data.gps,
  "data.gps",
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
  robotCurrentMode,
  robotTemperatureC,
  aiInferenceEngine,
  aiProcessingTimeMs,
  aiObjectsDetected,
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
return prisma.$transaction(async (transaction) => {
const robot = await lockRobotTelemetry(transaction, robotId);
const telemetryData = {
  robotId: robot.id,
  source,
  messageId,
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
  robotCurrentMode,
  robotTemperatureC,
  aiInferenceEngine,
  aiProcessingTimeMs,
  aiObjectsDetected,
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
  await transaction.telemetrySample.createMany({
    data: telemetryData,
    skipDuplicates: true,
  });

const savedTelemetrySample =
  await transaction.telemetrySample.findUnique({
    where: {
       robotId_source_messageId: {
        robotId: robot.id,
        source,
        messageId,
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
    "A telemetry message already exists with this source and messageId but different content.",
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
}, { isolationLevel: "ReadCommitted", timeout: 10_000 });
}
