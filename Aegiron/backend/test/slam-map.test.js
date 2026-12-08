import assert from "node:assert/strict";
import { test } from "node:test";

const databaseUrl = new URL("../src/config/database.js", import.meta.url);
test("SLAM contract validates a complete grid, preserves zeros and freezes normalized content", async t => {
  t.mock.module(databaseUrl, { namedExports: { prisma: {} } });
  const { parseSlamMapPayload, formatSlamMapSnapshot } = await import("../src/services/slam-map.service.js");
  const stamp = "2026-10-04T10:00:00.000Z";
  const now = Date.parse(stamp);
  const payload = { source: "slam-laptop", messageId: "map-boot1-7", observedAt: stamp,
    map: { frameId: "robot_1/map", width: 2, height: 2, resolutionM: 0.05,
      origin: { xM: -2, yM: 0, yawRad: Math.PI / 2 }, cells: [0, 100, -1, 50] },
    robotPose: { xM: 0, yM: 0, yawRad: 0 } };
  const parsed = parseSlamMapPayload(payload, now);
  assert.deepEqual([...parsed.cellsBytes], [0, 100, 255, 50]);
  const equivalent = structuredClone(payload);
  equivalent.observedAt = "2026-10-04T13:00:00+03:00";
  equivalent.robotPose.yM = -0;
  assert.equal(parseSlamMapPayload(equivalent, now).contentHash, parsed.contentHash);
  payload.map.cells[0] = 100;
  assert.equal(parsed.cellsBytes[0], 0, "Prepared cells are independent of the producer's mutable array.");
  assert.notEqual(parseSlamMapPayload(payload, now).contentHash, parsed.contentHash);
  const snapshot = { ...parsed, id: "00000000-0000-4000-8000-000000000001",
    robotId: "00000000-0000-4000-8000-000000000002", receivedAt: new Date(now), observedAt: new Date(now) };
  const fresh = formatSlamMapSnapshot(snapshot, new Date(now + 59_999));
  assert.deepEqual(fresh.cells, [0, 100, -1, 50]);
  assert.deepEqual(fresh.robotPose, { xM: 0, yM: 0, yawRad: 0 });
  assert.equal(fresh.isStale, false);
  assert.equal(formatSlamMapSnapshot(snapshot, new Date(now + 60_000)).isStale, true);
  assert.equal(formatSlamMapSnapshot({ ...snapshot, observedAt: new Date(now + 300_000) }, new Date(now + 60_000)).isStale, true,
    "A future device timestamp cannot extend freshness beyond receipt time.");
  delete payload.robotPose;
  const noPose = parseSlamMapPayload(payload, now);
  assert.equal(noPose.robotXM, null);
  assert.equal(noPose.robotYawRad, null);
});

test("SLAM rejects malformed dimensions, occupancy, frame, pose and timestamp before allocating storage", async t => {
  t.mock.module(databaseUrl, { namedExports: { prisma: {} } });
  const { parseSlamMapPayload } = await import("../src/services/slam-map.service.js");
  const stamp = "2026-10-04T10:00:00.000Z", now = Date.parse(stamp);
  const valid = { source: "slam-laptop", messageId: "map-1", observedAt: stamp,
    map: { frameId: "map", width: 2, height: 1, resolutionM: 0.1,
      origin: { xM: 0, yM: 0, yawRad: 0 }, cells: [0, -1] } };
  const mutations = [
    p => { p.source = "esp32"; }, p => { p.messageId = "map 1"; },
    p => { p.observedAt = "2026-10-04T10:00:00"; }, p => { p.observedAt = "2026-02-30T10:00:00Z"; },
    p => { p.observedAt = "2026-10-04T10:05:00.001Z"; },
    p => { p.map.width = 0; }, p => { p.map.width = true; }, p => { p.map.width = "2"; },
    p => { p.map.width = 1.5; }, p => { p.map.height = 1025; },
    p => { p.map.width = 1024; p.map.height = 1024; },
    p => { p.map.cells = [0]; }, p => { p.map.cells = "00"; },
    ...[101, -2, 1.5, NaN, Infinity, true, null, "0"].map(value => p => { p.map.cells[0] = value; }),
    ...[0, -1, 1001, NaN, Infinity, true, "0.1"].map(value => p => { p.map.resolutionM = value; }),
    p => { p.map.frameId = "<map>"; }, p => { p.map.frameId = "map frame"; },
    p => { p.map.frameId = "m".repeat(101); }, p => { p.map.origin.yawRad = Math.PI + 0.01; },
    p => { p.map.origin.xM = Infinity; }, p => { p.map.origin.yM = 1_000_000_001; },
    p => { p.robotPose = { xM: 0, yM: 0 }; }, p => { p.robotPose = []; },
    p => { p.robotPose = { xM: 0, yM: 0, yawRad: false }; },
    p => { p.map.extra = 1; }, p => { p.extra = true; }, p => { delete p.map.origin; },
  ];
  for (const mutate of mutations) {
    const payload = structuredClone(valid); mutate(payload);
    assert.throws(() => parseSlamMapPayload(payload, now), error => error.status === 400);
  }
  const max = structuredClone(valid);
  max.map.width = 1024; max.map.height = 256; max.map.cells = Array(262_144).fill(-1);
  assert.equal(parseSlamMapPayload(max, now).cellsBytes.length, 262_144);
  const sparse = structuredClone(valid); delete sparse.map.cells[0];
  assert.throws(() => parseSlamMapPayload(sparse, now), error => error.status === 400);
});
