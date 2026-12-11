import "./require-owned-postgres.js";
import assert from "node:assert/strict";
import { test, after } from "node:test";
import { prisma } from "../../src/config/database.js";
import { Prisma } from "../../generated/prisma/client.ts";
import {
  buildLatestTelemetryReadQuery,
  buildTelemetryHistoryReadQuery,
  formatTelemetryReadRow,
} from "../../src/services/telemetry-read.service.js";

const ROBOT = "00000000-0000-4000-8000-000000000001";
const OTHER = "00000000-0000-4000-8000-000000000002";
const START = Date.parse("2026-09-13T12:00:00.000Z");
const time = (seconds) => new Date(START + seconds * 1000).toISOString();
const record = (id, observed, received = observed, fields = {}) => ({
  id, robot_id: ROBOT, observed_at: time(observed), received_at: time(received), ...fields,
});

// Statement-local rows exercise the real SQL on native PostgreSQL. They shadow
// the application table, and the transaction is explicitly read-only.
async function queryFixture(records, query) {
  return prisma.$transaction(async (transaction) => {
    await transaction.$executeRawUnsafe("SET TRANSACTION READ ONLY");
    return transaction.$queryRaw(Prisma.sql`
      WITH "telemetry_samples" AS (
        SELECT * FROM jsonb_to_recordset(${JSON.stringify(records)}::jsonb) AS fixture(
          id integer, robot_id uuid, observed_at timestamptz, received_at timestamptz,
          roll_deg numeric, pitch_deg numeric, yaw_deg numeric,
          robot_battery_pct numeric, robot_battery_voltage_v numeric,
          controller_battery_pct numeric, controller_battery_voltage_v numeric,
          communication_quality_pct numeric, ai_inference_load_pct numeric,
          robot_current_mode varchar(50), robot_temperature_c numeric,
          ai_inference_engine varchar(100), ai_processing_time_ms numeric, ai_objects_detected integer,
          latitude numeric, longitude numeric, altitude_m numeric, gps_satellite_count integer,
          ultrasonic_front_cm numeric, ultrasonic_left_cm numeric,
          ultrasonic_right_cm numeric, ultrasonic_rear_cm numeric
        )
      ) SELECT * FROM (${query}) AS result
    `);
  });
}

async function latest(records, evaluated = 10) {
  const rows = await queryFixture(records, buildLatestTelemetryReadQuery(ROBOT));
  return rows[0] ? formatTelemetryReadRow(rows[0], { evaluatedAt: time(evaluated) }) : null;
}

after(() => prisma.$disconnect());

test("FIX-012 native: normal chronological observations select the newest measurement", async () => {
  const result = await latest([
    record(1, 1, 1.1, { robot_battery_pct: 80 }),
    record(2, 2, 2.1, { robot_battery_pct: 79 }),
  ]);
  assert.equal(result.id, 2);
  assert.equal(result.robotBattery.percentage, 79);
});

test("FIX-012 native: a future sensor clock cannot mask a later corrected observation", async () => {
  const result = await latest([
    record(1, 241, 1, { roll_deg: 90 }),
    record(2, 2, 2.1, { roll_deg: 5 }),
  ]);
  assert.equal(result.id, 2);
  assert.equal(result.orientation.rollDeg, 5);
  assert.equal(result.fieldMetadata.orientation.rollDeg.sampleId, 2);
});

test("FIX-012 native: a corrected observation wins an effective-time tie by server reception", async () => {
  const result = await latest([
    record(90, 241, 1, { pitch_deg: 90 }),
    record(2, 1, 2, { pitch_deg: 5 }),
  ]);
  assert.equal(result.id, 2);
  assert.equal(result.orientation.pitchDeg, 5);
});

test("FIX-012 native: a late historical packet does not win merely because it arrived last", async () => {
  const result = await latest([
    record(1, 5, 5.1, { robot_battery_pct: 70 }),
    record(2, -300, 9, { robot_battery_pct: 99 }),
  ]);
  assert.equal(result.id, 1);
  assert.equal(result.robotBattery.percentage, 70);
});

test("FIX-012 native: duplicate-valued observations remain deterministic", async () => {
  const result = await latest([
    record(1, 1, 1, { ultrasonic_front_cm: 72.5 }),
    record(2, 2, 2, { ultrasonic_front_cm: 72.5 }),
  ]);
  assert.equal(result.distanceSensors.frontCm, 72.5);
  assert.equal(result.fieldMetadata.distanceSensors.frontCm.sampleId, 2);
});

test("FIX-012 native: a replayed old observation cannot replace a genuinely newer value", async () => {
  const result = await latest([
    record(1, 1, 1, { communication_quality_pct: 20 }),
    record(2, 5, 5, { communication_quality_pct: 90 }),
    record(3, 1, 8, { communication_quality_pct: 20 }),
  ]);
  assert.equal(result.communication.qualityPercentage, 90);
  assert.equal(result.fieldMetadata.communication.qualityPercentage.sampleId, 2);
});

test("FIX-012 native: equal effective and receipt times use the greatest sample ID", async () => {
  const result = await latest([
    record(1, 2, 3, { yaw_deg: 1 }),
    record(2, 2, 3, { yaw_deg: 2 }),
  ]);
  assert.equal(result.id, 2);
  assert.equal(result.orientation.yawDeg, 2);
});

test("FIX-012 native: independent source fields retain their provenance and robot isolation", async () => {
  const result = await latest([
    record(1, 1, 1, { robot_battery_pct: 80 }),
    record(2, 242, 2, { ai_inference_engine: "old", ai_processing_time_ms: 99, ai_objects_detected: 99 }),
    record(3, 3, 3, { ai_inference_engine: "current", ai_processing_time_ms: 0, ai_objects_detected: 0 }),
    record(99, 9, 9, { robot_id: OTHER, robot_battery_pct: 1, ai_inference_engine: "other" }),
  ]);
  assert.equal(result.robotBattery.percentage, 80);
  assert.equal(result.fieldMetadata.robotBattery.percentage.sampleId, 1);
  for (const field of ["inferenceEngine", "processingTimeMs", "objectsDetected"]) {
    assert.equal(result.fieldMetadata.ai[field].sampleId, 3);
  }
  assert.equal(result.ai.inferenceEngine, "current");
  assert.equal(result.ai.processingTimeMs, 0);
  assert.equal(result.ai.objectsDetected, 0);
});

test("FIX-012 native: missing and null fields do not erase an earlier observation", async () => {
  const result = await latest([
    record(1, 1, 1, { robot_battery_pct: 80, pitch_deg: 4 }),
    record(2, 2, 2, { robot_battery_pct: null, ultrasonic_front_cm: 10 }),
  ]);
  assert.equal(result.robotBattery.percentage, 80);
  assert.equal(result.orientation.pitchDeg, 4);
  assert.equal(result.robotBattery.voltageV, null);
  assert.equal(result.fieldMetadata.robotBattery.voltageV, null);
});

test("FIX-012 native: zero readings survive corrected clocks", async () => {
  const result = await latest([
    record(1, 241, 1, { ultrasonic_front_cm: 40, roll_deg: 20 }),
    record(2, 2, 2, { ultrasonic_front_cm: 0, roll_deg: 0, gps_satellite_count: 0 }),
  ]);
  assert.equal(result.distanceSensors.frontCm, 0);
  assert.equal(result.orientation.rollDeg, 0);
  assert.equal(result.gps.satelliteCount, 0);
});

test("FIX-012 native: sparse messages select each latest useful field independently", async () => {
  const result = await latest([
    record(1, 241, 1, { robot_battery_pct: 99, ultrasonic_front_cm: 99 }),
    record(2, 2, 2, { robot_battery_pct: 80 }),
    record(3, 3, 3, { latitude: 31.95, longitude: 35.91 }),
  ]);
  assert.equal(result.id, 3);
  assert.equal(result.robotBattery.percentage, 80);
  assert.equal(result.distanceSensors.frontCm, 99);
  assert.equal(result.fieldMetadata.distanceSensors.frontCm.sampleId, 1);
});

test("FIX-012 native: future timestamps do not extend the exact freshness boundary", async () => {
  const records = [record(1, 240, 0, { roll_deg: 5 })];
  assert.equal((await latest(records, 59.999)).fieldMetadata.orientation.rollDeg.isStale, false);
  const expired = await latest(records, 60);
  assert.equal(expired.fieldMetadata.orientation.rollDeg.isStale, true);
  assert.equal(expired.fieldMetadata.orientation.rollDeg.observedAt, time(240));
  assert.equal(expired.fieldMetadata.orientation.rollDeg.receivedAt, time(0));
});

test("FIX-012 native: out-of-order IDs and ingestion do not replace measurement chronology", async () => {
  const result = await latest([
    record(1, 8, 8, { roll_deg: 8 }),
    record(3, 1, 9, { roll_deg: 1 }),
    record(2, 4, 5, { roll_deg: 4 }),
  ]);
  assert.equal(result.id, 1);
  assert.equal(result.orientation.rollDeg, 8);
});

test("FIX-012 native: latest selection and historical observation ordering have distinct semantics", async () => {
  const records = [
    record(1, 241, 1, { roll_deg: 90 }),
    record(2, 2, 2, { roll_deg: 5 }),
  ];
  const current = await latest(records);
  const history = await queryFixture(records, buildTelemetryHistoryReadQuery(
    ROBOT, new Date(START), new Date(START + 300_000), 300,
  ));
  assert.equal(current.orientation.rollDeg, 5);
  assert.equal(history.length, 1);
  const historical = formatTelemetryReadRow(history[0]);
  assert.equal(historical.orientation.rollDeg, 90);
  assert.equal(historical.fieldMetadata.orientation.rollDeg.observedAt, time(241));
  assert.equal(Object.hasOwn(historical.fieldMetadata.orientation.rollDeg, "isStale"), false);
});

test("FIX-012 native: original timestamps and IDs remain intact for raw-record correspondence", async () => {
  const records = [record(1, 241, 1, { robot_battery_pct: 80 })];
  const serializedBefore = JSON.stringify(records);
  const result = await latest(records);
  assert.equal(result.observedAt, time(241));
  assert.equal(result.receivedAt, time(1));
  assert.equal(result.fieldMetadata.robotBattery.percentage.sampleId, 1);
  assert.equal(result.fieldMetadata.robotBattery.percentage.observedAt, time(241));
  assert.equal(result.fieldMetadata.robotBattery.percentage.receivedAt, time(1));
  assert.equal(JSON.stringify(records), serializedBefore);
});

test("FIX-012 native: corrected GPS coordinates keep paired provenance without fabricating ancillary readings", async () => {
  const result = await latest([
    record(1, 0, 0, { latitude: 31.94, longitude: 35.90, altitude_m: 760, gps_satellite_count: 0 }),
    record(2, 241, 1, { latitude: 32, longitude: 36 }),
    record(3, 2, 2, { latitude: 31.95, longitude: 35.91 }),
  ]);
  assert.equal(result.gps.latitude, 31.95);
  assert.equal(result.gps.longitude, 35.91);
  assert.equal(result.fieldMetadata.gps.latitude.sampleId, 3);
  assert.equal(result.fieldMetadata.gps.longitude.sampleId, 3);
  assert.equal(result.fieldMetadata.gps.latitude.observedAt, result.fieldMetadata.gps.longitude.observedAt);
  assert.equal(result.gps.altitudeM, 760);
  assert.equal(result.gps.satelliteCount, 0);
  assert.equal(result.fieldMetadata.gps.altitudeM.sampleId, 1);
  assert.equal(result.fieldMetadata.gps.satelliteCount.sampleId, 1);
});
