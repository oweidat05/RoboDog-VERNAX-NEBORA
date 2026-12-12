import "./require-owned-postgres.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test, after } from "node:test";
import { prisma } from "../../src/config/database.js";
import { Prisma } from "../../generated/prisma/client.ts";
import {
  buildLatestTelemetryReadQuery,
  buildTelemetryHistoryReadQuery,
  formatTelemetryReadRow,
} from "../../src/services/telemetry-read.service.js";
import { getRobotTelemetrySamples } from "../../src/services/telemetry.service.js";

const ROBOT = "00000000-0000-4000-8000-000000000001";
const OTHER_ROBOT = "00000000-0000-4000-8000-000000000002";
const START = Date.parse("2026-09-13T12:00:00.123Z");
const record = (id, seconds, fields = {}) => ({
  id, robot_id: ROBOT,
  observed_at: new Date(START + seconds * 1000).toISOString(),
  received_at: new Date(START + seconds * 1000).toISOString(),
  ...fields,
});

// A statement-local fixture shadows the real table. READ ONLY also forbids writes.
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
          latitude numeric, longitude numeric, altitude_m numeric,
          gps_satellite_count integer,
          ultrasonic_front_cm numeric, ultrasonic_left_cm numeric,
          ultrasonic_right_cm numeric, ultrasonic_rear_cm numeric
        )
      ) SELECT * FROM (${query}) AS result
    `);
  });
}

after(() => prisma.$disconnect());

test("PostgreSQL deployment creates a valid index for the latest telemetry order", async () => {
  const [index] = await prisma.$queryRaw`
    SELECT indisready AS ready, indisvalid AS valid, pg_get_indexdef(indexrelid) AS definition
    FROM pg_index
    WHERE indrelid = 'public.telemetry_samples'::regclass
      AND indexrelid = to_regclass('public.telemetry_samples_robot_latest_idx')
  `;
  assert.ok(index, "expected the latest telemetry migration to create its index");
  assert.equal(index.ready, true);
  assert.equal(index.valid, true);
  assert.match(index.definition, /\(robot_id,\s*\(?least\(observed_at,\s*received_at\)\)? DESC,\s*received_at DESC,\s*id DESC\)$/i);
});

test("PostgreSQL: partial packets retain their own measurements and timestamps", async () => {
  const records = [
    record(1, 1, { robot_battery_pct: 80, robot_battery_voltage_v: 12.5 }),
    record(2, 2, { latitude: 31.953949, longitude: 35.910635 }),
    record(3, 3, { gps_satellite_count: 0, ultrasonic_front_cm: 0 }),
    record(4, -10, { robot_battery_pct: 99, received_at: record(4, 4).received_at }),
    record(99, 9, { robot_id: OTHER_ROBOT, robot_battery_pct: 1 }),
  ];
  const rows = await queryFixture(records, buildLatestTelemetryReadQuery(ROBOT));
  assert.equal(rows.length, 1);
  const result = formatTelemetryReadRow(rows[0], { evaluatedAt: new Date(START + 62_000) });
  assert.equal(result.id, 3);
  assert.equal(result.robotBattery.percentage, 80);
  assert.equal(result.gps.latitude, 31.953949);
  assert.equal(result.gps.longitude, 35.910635);
  assert.equal(result.gps.satelliteCount, 0);
  assert.equal(result.distanceSensors.frontCm, 0);
  assert.equal(result.fieldMetadata.robotBattery.percentage.sampleId, 1);
  assert.equal(result.fieldMetadata.robotBattery.percentage.observedAt, records[0].observed_at);
  assert.equal(result.fieldMetadata.robotBattery.percentage.isStale, true);
  assert.equal(result.fieldMetadata.distanceSensors.frontCm.isStale, false);
  assert.equal(result.controllerBattery.percentage, null);
});

test("PostgreSQL: history combines fields only within their bucket and respects boundaries", async () => {
  const records = [
    record(1, 0, { robot_battery_pct: 80 }),
    record(2, 2, { latitude: 31.95, longitude: 35.91 }),
    record(3, 9.999, { robot_battery_pct: 79 }),
    record(4, 10, { ultrasonic_front_cm: 0 }),
    record(5, 30, { robot_battery_pct: 10 }),
    record(6, -0.001, { robot_battery_pct: 11 }),
    record(7, 1, { robot_id: OTHER_ROBOT, robot_battery_pct: 12 }),
  ];
  const rows = await queryFixture(records, buildTelemetryHistoryReadQuery(
    ROBOT, new Date(START), new Date(START + 30_000), 10,
  ));
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map(row => row.sourceSampleCount), [4, 4]);
  assert.deepEqual(rows.map(row => row.bucketIndex), [0, 1]);
  const [first, second] = rows.map(row => formatTelemetryReadRow(row));
  assert.equal(first.robotBattery.percentage, 79);
  assert.equal(first.gps.latitude, 31.95);
  assert.equal(first.fieldMetadata.gps.latitude.sampleId, 2);
  assert.equal(first.fieldMetadata.robotBattery.percentage.sampleId, 3);
  assert.equal(second.distanceSensors.frontCm, 0);
  assert.equal(second.robotBattery.percentage, null, "do not invent measurements in a later bucket");
  assert.equal("isStale" in first.fieldMetadata.gps.latitude, false);
});

test("PostgreSQL: latest and history preserve empty results", async () => {
  assert.deepEqual(await queryFixture([], buildLatestTelemetryReadQuery(ROBOT)), []);
  assert.deepEqual(await queryFixture([], buildTelemetryHistoryReadQuery(
    ROBOT, new Date(START), new Date(START + 3600_000), 4,
  )), []);
});

test("PostgreSQL: history chooses independent field winners by observation time then ID, not receipt", async () => {
  const records = [
    record(1, 1, { latitude: 31.95, longitude: 35.91 }),
    record(2, 8, { robot_battery_pct: 41, roll_deg: 0, received_at: record(2, 19).received_at }),
    record(3, 8, { robot_battery_pct: 42, robot_current_mode: "manual" }),
    record(4, 8, { ultrasonic_front_cm: 0 }),
    record(5, 11, { ai_objects_detected: 0, ai_inference_engine: "fixture-cpu" }),
    record(6, 19),
    record(7, 29),
    record(99, 9.5, { robot_id: OTHER_ROBOT, robot_battery_pct: 99 }),
    record(100, 30, { robot_battery_pct: 100 }),
  ];
  const rows = await queryFixture(records, buildTelemetryHistoryReadQuery(
    ROBOT, new Date(START), new Date(START + 30_000), 10,
  ));
  assert.deepEqual(rows.map(row => [row.bucketIndex, row.id, row.sourceSampleCount]), [
    [0, 4, 7], [1, 6, 7], [2, 7, 7],
  ]);
  const [first, second, unmeasured] = rows.map(row => formatTelemetryReadRow(row));
  assert.equal(first.observedAt, records[3].observed_at);
  assert.equal(first.receivedAt, records[3].received_at);
  assert.equal(rows[0].observations.robotBatteryPct.value, 42);
  assert.equal(rows[0].observations.robotCurrentMode.value, "manual");
  assert.equal(first.robotBattery.percentage, 42);
  assert.equal(first.fieldMetadata.robotBattery.percentage.sampleId, 3);
  assert.equal(first.orientation.rollDeg, 0);
  assert.equal(first.fieldMetadata.orientation.rollDeg.sampleId, 2);
  assert.equal(first.fieldMetadata.orientation.rollDeg.receivedAt, records[1].received_at);
  assert.equal(first.robotState.currentMode, "manual");
  assert.equal(first.gps.latitude, 31.95);
  assert.equal(first.fieldMetadata.gps.longitude.sampleId, 1);
  assert.equal(first.distanceSensors.frontCm, 0);
  assert.equal(second.ai.objectsDetected, 0);
  assert.equal(second.ai.inferenceEngine, "fixture-cpu");
  assert.equal(second.fieldMetadata.ai.objectsDetected.sampleId, 5);
  assert.equal(second.robotBattery.percentage, null);
  assert.equal(second.fieldMetadata.robotBattery.percentage, null);
  assert.equal(rows[2].observations, null);
  for (const group of Object.keys(unmeasured.fieldMetadata)) {
    assert.ok(Object.values(unmeasured[group]).every(value => value === null));
    assert.ok(Object.values(unmeasured.fieldMetadata[group]).every(value => value === null));
  }
});

test("PostgreSQL: partial runtime messages retain strings, zero counts and original freshness", async () => {
  const records = [
    record(1, 1, { robot_current_mode: "manual", robot_temperature_c: 0 }),
    record(2, 2, { ai_inference_engine: "ONNX Runtime", ai_processing_time_ms: 0, ai_objects_detected: 0 }),
    record(3, 3, { latitude: 31.95, longitude: 35.91 }),
    record(4, 4, { robot_current_mode: null, robot_temperature_c: null, ai_inference_engine: null }),
    record(5, 62, { robot_current_mode: "standby" }),
    record(99, 63, { robot_id: OTHER_ROBOT, robot_current_mode: "other", ai_inference_engine: "Other engine" }),
  ];
  const [row] = await queryFixture(records, buildLatestTelemetryReadQuery(ROBOT));
  const result = formatTelemetryReadRow(row, { evaluatedAt: new Date(START + 63_000) });
  assert.equal(result.id, 5);
  assert.deepEqual(result.robotState, { currentMode: "standby", temperatureC: 0 });
  assert.equal(result.fieldMetadata.robotState.currentMode.sampleId, 5);
  assert.equal(result.fieldMetadata.robotState.currentMode.isStale, false);
  assert.equal(result.fieldMetadata.robotState.temperatureC.sampleId, 1);
  assert.equal(result.fieldMetadata.robotState.temperatureC.isStale, true);
  assert.deepEqual(result.ai, {
    inferenceLoadPercentage: null, inferenceEngine: "ONNX Runtime", processingTimeMs: 0, objectsDetected: 0,
  });
  for (const field of ["inferenceEngine", "processingTimeMs", "objectsDetected"]) {
    assert.equal(result.fieldMetadata.ai[field].sampleId, 2);
    assert.equal(result.fieldMetadata.ai[field].observedAt, records[1].observed_at);
    assert.equal(result.fieldMetadata.ai[field].isStale, true);
  }
  assert.equal(result.gps.latitude, 31.95);
});

test("PostgreSQL: runtime history keeps frame provenance and leaves unobserved buckets empty", async () => {
  const records = [
    record(1, 1, { robot_current_mode: "manual", robot_temperature_c: 41.25 }),
    record(2, 2, { ai_inference_engine: "ONNX Runtime", ai_processing_time_ms: 0, ai_objects_detected: 0 }),
    record(3, 9, { robot_current_mode: "standby" }),
    record(4, 10, { latitude: 31.95, longitude: 35.91 }),
    record(5, 21, { ai_inference_engine: "TensorRT", ai_processing_time_ms: 12.125, ai_objects_detected: 2 }),
  ];
  const rows = await queryFixture(records, buildTelemetryHistoryReadQuery(
    ROBOT, new Date(START), new Date(START + 30_000), 10,
  ));
  assert.deepEqual(rows.map(row => row.bucketIndex), [0, 1, 2]);
  const [first, second, third] = rows.map(row => formatTelemetryReadRow(row));
  assert.deepEqual(first.robotState, { currentMode: "standby", temperatureC: 41.25 });
  assert.equal(first.fieldMetadata.robotState.currentMode.sampleId, 3);
  assert.equal(first.fieldMetadata.robotState.temperatureC.sampleId, 1);
  assert.equal(first.ai.inferenceEngine, "ONNX Runtime");
  assert.equal(first.ai.processingTimeMs, 0);
  assert.equal(first.ai.objectsDetected, 0);
  assert.equal(first.fieldMetadata.ai.objectsDetected.sampleId, 2);
  assert.equal(Object.hasOwn(first.fieldMetadata.ai.inferenceEngine, "isStale"), false);
  assert.deepEqual(second.robotState, { currentMode: null, temperatureC: null });
  assert.equal(second.ai.inferenceEngine, null);
  assert.equal(second.ai.processingTimeMs, null);
  assert.equal(second.ai.objectsDetected, null);
  assert.equal(second.fieldMetadata.ai.objectsDetected, null);
  assert.equal(third.robotState.currentMode, null);
  assert.equal(third.ai.inferenceEngine, "TensorRT");
  assert.equal(third.ai.processingTimeMs, 12.125);
  assert.equal(third.ai.objectsDetected, 2);
  for (const field of ["inferenceEngine", "processingTimeMs", "objectsDetected"]) {
    assert.equal(third.fieldMetadata.ai[field].sampleId, 5);
    assert.equal(third.fieldMetadata.ai[field].observedAt, records[4].observed_at);
  }
});

test("PostgreSQL: an unaligned 24-hour window stays within the chart point limit", async () => {
  const records = Array.from({ length: 1300 }, (_, i) => record(i + 1, i * 66, { roll_deg: i }));
  const rows = await queryFixture(records, buildTelemetryHistoryReadQuery(
    ROBOT, new Date(START), new Date(START + 24 * 3600_000), 87,
  ));
  assert(rows.length <= 1000);
  assert(rows.length > 900);
  assert.equal(rows[0].sourceSampleCount, 1300);
  assert(rows.every((row, i) => i === 0 || row.bucketIndex > rows[i - 1].bucketIndex));
});

test("PostgreSQL: the first page waits for the ingestion gate before freezing its view", async (t) => {
  const id = randomUUID();
  const robot = await prisma.robot.create({ data: { id, code: "gate-" + id, name: "Synthetic telemetry gate" }, select: { id: true } });
  t.after(() => prisma.robot.delete({ where: { id } }));
  let release;
  let ready;
  const releaseGate = new Promise(resolve => { release = resolve; });
  const gateReady = new Promise(resolve => { ready = resolve; });
  // Hold the same row lock as ingestion, without changing a row or a sequence.
  const gate = prisma.$transaction(async transaction => {
    await transaction.$queryRaw`SELECT id FROM robots WHERE id = ${robot.id}::uuid FOR NO KEY UPDATE`;
    const [{ pid }] = await transaction.$queryRaw`SELECT pg_backend_pid() AS pid`;
    ready(pid);
    await releaseGate;
  }, { timeout: 10_000 });
  let pageOutcome;
  try {
    const blockerPid = await Promise.race([gateReady, gate.then(() => { throw new Error("Gate ended early"); })]);
    pageOutcome = getRobotTelemetrySamples(robot.id, "1h", "1", "50")
      .then(value => ({ value }), error => ({ error }));
    let sawLockWait = false;
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const [{ waiting }] = await prisma.$queryRaw`
        SELECT EXISTS (
          SELECT 1 FROM pg_stat_activity
          WHERE ${blockerPid}::integer = ANY(pg_blocking_pids(pid))
        ) AS waiting
      `;
      if (waiting) { sawLockWait = true; break; }
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    assert.equal(sawLockWait, true, "snapshot acquisition must wait for the previous writer");
  } finally {
    release();
    await gate;
  }
  const outcome = await pageOutcome;
  if (outcome.error) throw outcome.error;
  assert.equal(typeof outcome.value.snapshot, "string");
});
