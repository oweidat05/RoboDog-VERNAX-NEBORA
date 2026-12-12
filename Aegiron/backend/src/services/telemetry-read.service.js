import { Prisma } from "../../generated/prisma/client.ts";

export const TELEMETRY_READING_MAX_AGE_MS = 60 * 1000;

// Column identifiers come exclusively from this fixed list. Request values are
// always bound SQL parameters; null means this message did not observe a field.
const TELEMETRY_FIELDS = [
  ["rollDeg", "roll_deg", "orientation", "rollDeg"],
  ["pitchDeg", "pitch_deg", "orientation", "pitchDeg"],
  ["yawDeg", "yaw_deg", "orientation", "yawDeg"],
  ["robotBatteryPct", "robot_battery_pct", "robotBattery", "percentage"],
  ["robotBatteryVoltageV", "robot_battery_voltage_v", "robotBattery", "voltageV"],
  ["controllerBatteryPct", "controller_battery_pct", "controllerBattery", "percentage"],
  ["controllerBatteryVoltageV", "controller_battery_voltage_v", "controllerBattery", "voltageV"],
  ["communicationQualityPct", "communication_quality_pct", "communication", "qualityPercentage"],
  ["aiInferenceLoadPct", "ai_inference_load_pct", "ai", "inferenceLoadPercentage"],
  ["robotCurrentMode", "robot_current_mode", "robotState", "currentMode", "text"],
  ["robotTemperatureC", "robot_temperature_c", "robotState", "temperatureC"],
  ["aiInferenceEngine", "ai_inference_engine", "ai", "inferenceEngine", "text"],
  ["aiProcessingTimeMs", "ai_processing_time_ms", "ai", "processingTimeMs"],
  ["aiObjectsDetected", "ai_objects_detected", "ai", "objectsDetected"],
  ["latitude", "latitude", "gps", "latitude"],
  ["longitude", "longitude", "gps", "longitude"],
  ["altitudeM", "altitude_m", "gps", "altitudeM"],
  ["gpsSatelliteCount", "gps_satellite_count", "gps", "satelliteCount"],
 ["ultrasonicFrontCm", "ultrasonic_front_cm", "distanceSensors", "frontCm"],
["ultrasonicLeftCm", "ultrasonic_left_cm", "distanceSensors", "leftCm"],
["ultrasonicRightCm", "ultrasonic_right_cm", "distanceSensors", "rightCm"],
["ultrasonicRearCm", "ultrasonic_rear_cm", "distanceSensors", "rearCm"],
];

export function buildLatestTelemetryReadQuery(robotId) {
  const fieldQueries = TELEMETRY_FIELDS.map(([fieldName, columnName]) => {
    const column = Prisma.raw(`"${columnName}"`);
    return Prisma.sql`(
      SELECT ${fieldName}::text AS "fieldName", to_jsonb(${column}) AS "value",
        "id", "observed_at", "received_at"
      FROM "telemetry_samples"
      WHERE "robot_id" = ${robotId}::uuid AND ${column} IS NOT NULL
      ORDER BY LEAST("observed_at", "received_at") DESC, "received_at" DESC, "id" DESC
      LIMIT 1
    )`;
  });

  // A single statement gives the envelope and every field one database snapshot.
  // Cap selection time at the original receipt so an ahead-of-server clock
  // cannot keep masking corrected readings. Late historical packets still use
  // their earlier observation time. Ties use receipt time, then sample ID.
  return Prisma.sql`
    SELECT "head"."id", "head"."observed_at" AS "observedAt",
      "head"."received_at" AS "receivedAt",
      (
        SELECT jsonb_object_agg("fieldName", jsonb_build_object(
          'value', "value", 'sampleId', "id",
          'observedAt', "observed_at", 'receivedAt', "received_at"
        ))
        FROM (${Prisma.join(fieldQueries, " UNION ALL ")}) AS "fieldObservations"
      ) AS "observations"
    FROM (
      SELECT "id", "observed_at", "received_at"
      FROM "telemetry_samples"
      WHERE "robot_id" = ${robotId}::uuid
      ORDER BY LEAST("observed_at", "received_at") DESC, "received_at" DESC, "id" DESC
      LIMIT 1
    ) AS "head"
  `;
}

export function buildTelemetryHistoryReadQuery(
  robotId,
  windowStart,
  windowEnd,
  bucketSeconds,
) {
  const candidateColumns = TELEMETRY_FIELDS.map(([, columnName]) =>
    Prisma.raw(`"${columnName}"`),
  );
  const rankColumn = fieldName => Prisma.raw(`"fieldRank_${fieldName}"`);
  const firstFieldRanks = TELEMETRY_FIELDS.map(([fieldName, columnName]) =>
    Prisma.sql`MIN("sampleRank") FILTER (WHERE ${Prisma.raw(`"${columnName}"`)} IS NOT NULL)
      OVER "bucketWindow" AS ${rankColumn(fieldName)}`,
  );
  const winningRanks = TELEMETRY_FIELDS.map(([fieldName]) => rankColumn(fieldName));
  const fieldValues = TELEMETRY_FIELDS.map(([fieldName, columnName]) =>
    Prisma.sql`(${fieldName}::text,
      CASE WHEN "sample"."sampleRank" = ${Prisma.raw(`"sample"."fieldRank_${fieldName}"`)}
        THEN to_jsonb(${Prisma.raw(`"sample"."${columnName}"`)}) END)`,
  );

  // Rank raw samples once per bucket using the existing history order. A
  // partitioned minimum identifies each field's first non-null sample.
  // Keep only the head and those field winners before expanding values;
  // avoid both sorting every expanded field and joining the large input
  // back to itself (which can be expensive for low-cardinality estimates).
  return Prisma.sql`
    WITH "candidates" AS (
      SELECT "id", "observed_at", "received_at", ${Prisma.join(candidateColumns)},
        FLOOR(EXTRACT(EPOCH FROM ("observed_at" - ${windowStart}::timestamptz)) /
          ${bucketSeconds})::integer AS "bucketIndex"
      FROM "telemetry_samples"
      WHERE "robot_id" = ${robotId}::uuid
        AND "observed_at" >= ${windowStart}::timestamptz
        AND "observed_at" < ${windowEnd}::timestamptz
    ), "ranked" AS (
      SELECT *, ROW_NUMBER() OVER (
        PARTITION BY "bucketIndex" ORDER BY "observed_at" DESC, "id" DESC
      ) AS "sampleRank"
      FROM "candidates"
    ), "fieldRanks" AS (
      SELECT *, COUNT(*) OVER "bucketWindow" AS "bucketCount",
        ${Prisma.join(firstFieldRanks)}
      FROM "ranked"
      WINDOW "bucketWindow" AS (PARTITION BY "bucketIndex")
    ), "winners" AS (
      SELECT * FROM "fieldRanks"
      WHERE "sampleRank" = 1 OR "sampleRank" IN (${Prisma.join(winningRanks)})
    )
    SELECT MAX("sample"."id") FILTER (WHERE "sample"."sampleRank" = 1) AS "id",
      MAX("sample"."observed_at") FILTER (WHERE "sample"."sampleRank" = 1) AS "observedAt",
      MAX("sample"."received_at") FILTER (WHERE "sample"."sampleRank" = 1) AS "receivedAt",
      "sample"."bucketIndex",
      SUM(MAX("sample"."bucketCount")) OVER ()::integer AS "sourceSampleCount",
      jsonb_object_agg("field"."fieldName", jsonb_build_object(
        'value', "field"."value",
        'sampleId', "sample"."id",
        'observedAt', "sample"."observed_at", 'receivedAt', "sample"."received_at"
      )) FILTER (WHERE "field"."value" IS NOT NULL) AS "observations"
    FROM "winners" AS "sample"
    LEFT JOIN LATERAL (VALUES ${Prisma.join(fieldValues)}) AS "field"("fieldName", "value")
      ON "field"."value" IS NOT NULL
    GROUP BY "sample"."bucketIndex"
    ORDER BY "sample"."bucketIndex" ASC
  `;
}

export function formatTelemetryReadRow(
  row,
  { evaluatedAt, staleAfterMs = TELEMETRY_READING_MAX_AGE_MS } = {},
) {
  // The envelope identifies the newest message; it does not date all values in
  // this aggregate. Consumers use fieldMetadata for each value's original time.
  const telemetry = {
    id: row.id,
    observedAt: new Date(row.observedAt).toISOString(),
    receivedAt: new Date(row.receivedAt).toISOString(),
  };
  const fieldMetadata = {};
  const evaluatedAtMs = evaluatedAt === undefined
    ? undefined
    : new Date(evaluatedAt).getTime();

  for (const [fieldName, , groupName, propertyName, valueType] of TELEMETRY_FIELDS) {
    telemetry[groupName] ??= {};
    fieldMetadata[groupName] ??= {};
    const observation = row.observations?.[fieldName];
    if (observation == null || observation.value == null) {
      telemetry[groupName][propertyName] = null;
      fieldMetadata[groupName][propertyName] = null;
      continue;
    }

    const observedAtMs = new Date(observation.observedAt).getTime();
    const receivedAtMs = new Date(observation.receivedAt).getTime();
    telemetry[groupName][propertyName] = valueType === "text"
      ? observation.value
      : Number(observation.value);
    const metadata = {
      sampleId: observation.sampleId,
      observedAt: new Date(observedAtMs).toISOString(),
      receivedAt: new Date(receivedAtMs).toISOString(),
    };
    if (evaluatedAtMs !== undefined) {
      // An ahead-of-server device clock cannot extend a reading's freshness.
      metadata.isStale =
        evaluatedAtMs - Math.min(observedAtMs, receivedAtMs) >= staleAfterMs;
    }
    fieldMetadata[groupName][propertyName] = metadata;
  }

  return { ...telemetry, fieldMetadata };
}
