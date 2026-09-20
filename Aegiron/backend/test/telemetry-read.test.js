import test from "node:test";
import assert from "node:assert/strict";
import { formatTelemetryReadRow } from "../src/services/telemetry-read.service.js";

const receivedAt = "2026-09-13T12:00:00.000Z";

function observation(value, sampleId, observedAt = receivedAt, receipt = observedAt) {
  return { value, sampleId, observedAt, receivedAt: receipt };
}

function row(observations) {
  return { id: 3, observedAt: receivedAt, receivedAt, observations };
}

test("an aggregate preserves independent battery/GPS provenance and unavailable fields", () => {
  const result = formatTelemetryReadRow(row({
    robotBatteryPct: observation(80, 1, "2026-09-13T11:58:00.000Z"),
    latitude: observation(31.95, 3),
    longitude: observation(35.91, 3),
  }), { evaluatedAt: receivedAt });

  assert.equal(result.id, 3);
  assert.equal(result.observedAt, receivedAt);
  assert.equal(result.robotBattery.percentage, 80);
  assert.equal(result.fieldMetadata.robotBattery.percentage.sampleId, 1);
  assert.equal(result.fieldMetadata.robotBattery.percentage.observedAt, "2026-09-13T11:58:00.000Z");
  assert.equal(result.fieldMetadata.robotBattery.percentage.isStale, true);
  assert.equal(result.gps.latitude, 31.95);
  assert.equal(result.fieldMetadata.gps.latitude.sampleId, 3);
  assert.equal(result.fieldMetadata.gps.latitude.isStale, false);
  assert.equal(result.robotBattery.voltageV, null);
  assert.equal(result.fieldMetadata.robotBattery.voltageV, null);
  assert.deepEqual(result.orientation, { rollDeg: null, pitchDeg: null, yawDeg: null });
});

test("zero measurements are present observations, including no satellites and empty battery", () => {
  const result = formatTelemetryReadRow(row({
    robotBatteryPct: observation(0, 3),
    gpsSatelliteCount: observation(0, 3),
    rollDeg: observation(0, 3),
    ultrasonicFrontCm: observation(0, 3),
  }));

  assert.equal(result.robotBattery.percentage, 0);
  assert.equal(result.gps.satelliteCount, 0);
  assert.equal(result.orientation.rollDeg, 0);
  assert.equal(result.distanceSensors.frontCm, 0);
 assert.equal(result.fieldMetadata.distanceSensors.frontCm.sampleId, 3);
});

test("freshness expires at the threshold using the original observation time", () => {
  const result = formatTelemetryReadRow(row({
    rollDeg: observation(1, 1, "2026-09-13T11:59:00.000Z", receivedAt),
    pitchDeg: observation(2, 2, "2026-09-13T11:59:00.001Z", receivedAt),
  }), { evaluatedAt: receivedAt });

  assert.equal(result.fieldMetadata.orientation.rollDeg.isStale, true);
  assert.equal(result.fieldMetadata.orientation.pitchDeg.isStale, false);
});

test("an ahead-of-server observation cannot make an old receipt fresh", () => {
  const result = formatTelemetryReadRow(row({
    rollDeg: observation(1, 1, "2026-09-13T12:04:00.000Z", "2026-09-13T11:58:00.000Z"),
  }), { evaluatedAt: receivedAt });

  assert.equal(result.fieldMetadata.orientation.rollDeg.isStale, true);
  assert.equal(result.fieldMetadata.orientation.rollDeg.observedAt, "2026-09-13T12:04:00.000Z");
});

test("history formats provenance without assigning present-day freshness or filling missing fields", () => {
  const result = formatTelemetryReadRow(row({
    aiInferenceLoadPct: observation(20, 2, "2025-01-01T00:00:00.000Z"),
  }));

  assert.equal(result.ai.inferenceLoadPercentage, 20);
  assert.equal(result.fieldMetadata.ai.inferenceLoadPercentage.observedAt, "2025-01-01T00:00:00.000Z");
  assert.equal(Object.hasOwn(result.fieldMetadata.ai.inferenceLoadPercentage, "isStale"), false);
  assert.equal(result.robotBattery.percentage, null);
});

test("a bucket without measurement observations preserves the complete null response shape", () => {
  const result = formatTelemetryReadRow(row(null));
  const groupNames = ["orientation", "robotBattery", "controllerBattery", "communication", "ai", "gps", "distanceSensors"];
  assert.equal(groupNames.flatMap((group) => Object.values(result[group])).length, 17);
  assert.equal(groupNames.flatMap((group) => Object.values(result[group])).every((value) => value === null), true);
  assert.equal(groupNames.flatMap((group) => Object.values(result.fieldMetadata[group])).every((value) => value === null), true);
});
