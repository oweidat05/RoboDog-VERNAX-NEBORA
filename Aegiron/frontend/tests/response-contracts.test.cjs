const assert = require("node:assert/strict");
const { test } = require("node:test");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");
const source = readFileSync(join(__dirname, "../assets/js/api/robot-api.js"), "utf8");
const now = "2026-12-13T10:00:00.000Z", before = "2026-12-13T09:00:00.000Z";
const robot = { id: "robot-1", code: "AEGIRON-01", name: "Robot 01" };
const sample = () => ({ id: 1, observedAt: now, receivedAt: now,
  distanceSensors: { frontCm: 0, leftCm: null }, ai: { inferenceEngine: "ONNX", inferenceLoadPercentage: null },
  fieldMetadata: { distanceSensors: { frontCm: { sampleId: 1, observedAt: now, receivedAt: now, isStale: false }, leftCm: null } } });
const subsystem = () => ({ ...robot, description: "Distance sensors", isCritical: true, status: "no-data",
  checkedAt: null, lastHeartbeatAt: null, latencyMs: null, uptimeSeconds: null });
function fixture() {
  let body;
  const window = { location: { hostname: "127.0.0.1" }, AbortController, setTimeout: () => 1, clearTimeout() {},
    fetch: async () => ({ ok: true, status: 200, json: async () => body }) };
  vm.runInNewContext(source, { window, URLSearchParams });
  return { api: window.aegironRobotApi, set: (value) => { body = value; } };
}
test("robot lists reject broken members and duplicates before stores select a robot", async () => {
  const h = fixture();
  for (const robots of [[null], [12], [{}], [{ ...robot, name: [] }], [{ ...robot, id: " " }], [robot, robot]]) {
    h.set({ robots });
    await assert.rejects(h.api.getRobots(), { code: "INVALID_ROBOTS_RESPONSE" });
  }
  for (const robots of [[], [robot]]) { h.set({ robots }); assert.equal((await h.api.getRobots()).length, robots.length); }
});
test("system status rejects malformed subsystems, events and a different robot", async () => {
  const h = fixture(), valid = { robot, freshness: { evaluatedAt: now, staleAfterMs: 60000 }, subsystems: [subsystem()], events: [] };
  h.set(valid); assert.equal((await h.api.getRobotSystemStatus(robot.id)).subsystems[0].latencyMs, null);
  for (const patch of [{ subsystems: [null] }, { subsystems: [subsystem(), subsystem()] },
    { subsystems: [{ ...subsystem(), checkedAt: "invalid" }] }, { subsystems: [{ ...subsystem(), latencyMs: -1 }] },
    { events: [null] }, { robot: { ...robot, id: "other" } }, { freshness: { evaluatedAt: now, staleAfterMs: 0 } }]) {
    h.set({ ...valid, ...patch });
    await assert.rejects(h.api.getRobotSystemStatus(robot.id), { code: "INVALID_SYSTEM_STATUS_RESPONSE" });
  }
});
test("heartbeat validates the window, each row and every state", async () => {
  const h = fixture(), valid = { robot, windowStart: before, windowEnd: now, bucketCount: 2,
    bucketDurationMs: 1800000, subsystems: [{ ...robot, states: ["online", "no-data"] }] };
  h.set(valid); assert.equal((await h.api.getRobotHeartbeatHistory(robot.id)).subsystems.length, 1);
  for (const patch of [{ subsystems: [null] }, { subsystems: [{ ...robot, states: ["online"] }] },
    { subsystems: [{ ...robot, states: ["online", "unknown"] }] }, { windowEnd: before }, { bucketDurationMs: 1000 }]) {
    h.set({ ...valid, ...patch });
    await assert.rejects(h.api.getRobotHeartbeatHistory(robot.id), { code: "INVALID_HEARTBEAT_RESPONSE" });
  }
});
test("latest telemetry preserves partial packets, zero and null, rejects invalid timestamps and values", async () => {
  const h = fixture();
  for (const telemetry of [null, sample()]) { h.set({ telemetry }); assert.equal((await h.api.getLatestRobotTelemetry(robot.id)).telemetry, telemetry); }
  for (const telemetry of [{}, { ...sample(), observedAt: "bad" }, { ...sample(), distanceSensors: null },
    { ...sample(), distanceSensors: { frontCm: "0" } }, { ...sample(), gps: { latitude: Infinity } },
    { ...sample(), fieldMetadata: { gps: null } }, { ...sample(), fieldMetadata: { gps: { latitude: {} } } }]) {
    h.set({ telemetry });
    await assert.rejects(h.api.getLatestRobotTelemetry(robot.id), { code: "INVALID_TELEMETRY_RESPONSE" });
  }
});
test("history rejects broken samples and keeps field provenance in a valid partial packet", async () => {
  const h = fixture(), valid = { range: "1h", windowStart: before, windowEnd: now, effectiveBucketSeconds: 4, samples: [sample()] };
  h.set(valid); assert.equal((await h.api.getRobotTelemetryHistory(robot.id)).samples[0].distanceSensors.frontCm, 0);
  for (const patch of [{ samples: [null] }, { samples: [{ ...sample(), id: 1.5 }] }, { range: "24h" }, { windowEnd: "not-a-date" }]) {
    h.set({ ...valid, ...patch });
    await assert.rejects(h.api.getRobotTelemetryHistory(robot.id), { code: "INVALID_TELEMETRY_HISTORY_RESPONSE" });
  }
});
test("raw samples reject inconsistent pages and snapshot changes instead of exporting mixed data", async () => {
  const h = fixture(), valid = { range: "1h", windowStart: before, windowEnd: now, page: 1, pageSize: 50,
    totalCount: 1, totalPages: 1, snapshot: "pinned", samples: [sample()] };
  const request = () => h.api.getRobotTelemetrySamples(robot.id, "1h", 1, 50, "pinned");
  h.set(valid); assert.equal((await request()).samples.length, 1);
  for (const patch of [{ samples: [null] }, { samples: [] }, { page: 2 }, { pageSize: 49 },
    { totalPages: 2 }, { snapshot: "different" }, { range: "6h" }, { samples: [sample(), sample()], totalCount: 2 }]) {
    h.set({ ...valid, ...patch });
    await assert.rejects(request(), { code: "INVALID_TELEMETRY_SAMPLES_RESPONSE" });
  }
  h.set({ ...valid, page: 2, samples: [] });
  assert.equal((await h.api.getRobotTelemetrySamples(robot.id, "1h", 2, 50, "pinned")).samples.length, 0);
});
