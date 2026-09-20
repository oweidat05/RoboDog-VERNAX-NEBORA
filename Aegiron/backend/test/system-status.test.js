import assert from "node:assert/strict";
import { test } from "node:test";
import { evaluateSubsystemHealth } from "../src/utils/subsystem-health.js";

const NOW = Date.parse("2026-09-12T12:00:00Z");
const robot = {
  id: "00000000-0000-4000-8000-000000000001",
  code: "AEGIRON-01",
  name: "Test robot",
};
const sampleAt = (state, ageMs, heartbeatAgeMs = null) => ({
  state,
  checkedAt: new Date(NOW - ageMs),
  lastHeartbeatAt: heartbeatAgeMs === null ? null : new Date(NOW - heartbeatAgeMs),
  latencyMs: 12,
  uptimeSeconds: 100,
});

test("missing data is unknown, while expired data retains its reported state", () => {
  assert.deepEqual(evaluateSubsystemHealth(null, NOW), {
    status: "no-data", reportedStatus: null, isStale: false,
  });
  for (const state of ["ONLINE", "DEGRADED", "OFFLINE", "NO_DATA"]) {
    const sample = sampleAt(state, 60_000);
    const before = structuredClone(sample);
    const result = evaluateSubsystemHealth(sample, NOW);
    assert.equal(result.status, "no-data");
    assert.equal(result.isStale, true);
    assert.deepEqual(sample, before, "reading freshness must not alter stored evidence");
  }
  assert.equal(evaluateSubsystemHealth(sampleAt("ONLINE", 59_999), NOW).status, "online");
});

test("old heartbeats invalidate live claims, but not a recent offline assessment", () => {
  for (const state of ["ONLINE", "DEGRADED"]) {
    const result = evaluateSubsystemHealth(sampleAt(state, 1_000, 61_000), NOW);
    assert.equal(result.status, "no-data");
    assert.equal(result.isStale, true);
  }
  const offline = evaluateSubsystemHealth(sampleAt("OFFLINE", 1_000, 61_000), NOW);
  assert.equal(offline.status, "offline");
  assert.equal(offline.isStale, false);
  assert.equal(evaluateSubsystemHealth(sampleAt("ONLINE", 1_000), NOW).status, "online");
  assert.equal(evaluateSubsystemHealth(sampleAt("NO_DATA", 1_000), NOW).isStale, false);
});

test("a device clock five minutes ahead cannot extend freshness past server receipt", () => {
  const sample = sampleAt("ONLINE", -5 * 60_000, -5 * 60_000);
  sample.monitorRun = { startedAt: new Date(NOW), completedAt: new Date(NOW) };
  assert.equal(evaluateSubsystemHealth(sample, NOW + 59_999).status, "online");
  assert.equal(evaluateSubsystemHealth(sample, NOW + 60_000).status, "no-data");
  assert.equal(evaluateSubsystemHealth(sample, NOW + 5 * 60_000).isStale, true);
});

test("system status services use freshness and strict dates without a real database", async (t) => {
  let subsystems = [];
  let transactionCalls = 0;
  const reachedTransaction = new Error("Validation passed to the transaction");
  t.mock.module(new URL("../src/config/database.js", import.meta.url), {
    namedExports: {
      prisma: {
        robot: { findUnique: async () => robot },
        subsystem: { findMany: async (query) => {
          if (query.select.healthSamples.take === 1) {
            assert.equal(query.select.healthSamples.select.monitorRun.select.completedAt, true);
          }
          return subsystems;
        } },
        systemEvent: { findMany: async () => [] },
        $transaction: async () => {
          transactionCalls += 1;
          throw reachedTransaction;
        },
      },
    },
  });
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const { getRobotSystemStatus, getRobotHeartbeatHistory, createRobotSystemStatusSnapshot } =
    await import("../src/services/system-status.service.js");

  await t.test("current API ages samples and exposes its evaluation time", async () => {
    subsystems = [
      { id: "old", code: "old", name: "Old", healthSamples: [sampleAt("ONLINE", 120_000)] },
      { id: "fresh", code: "fresh", name: "Fresh", healthSamples: [sampleAt("ONLINE", 1_000)] },
      { id: "missing", code: "missing", name: "Missing", healthSamples: [] },
      { id: "ahead", code: "ahead", name: "Ahead", healthSamples: [{
        ...sampleAt("ONLINE", -300_000),
        monitorRun: { startedAt: new Date(NOW - 70_000), completedAt: new Date(NOW - 60_000) },
      }] },
    ];
    const result = await getRobotSystemStatus(robot.id);
    assert.deepEqual(result.subsystems.map(row => row.status), ["no-data", "online", "no-data", "no-data"]);
    assert.equal(result.subsystems[0].reportedStatus, "online");
    assert.equal(result.subsystems[0].isStale, true);
    assert.equal(result.subsystems[2].isStale, false);
    assert.equal(result.subsystems[2].receivedAt, null);
    assert.equal(result.subsystems[3].receivedAt.toISOString(), new Date(NOW - 60_000).toISOString());
    subsystems[3].healthSamples[0].monitorRun.completedAt = null;
    const pendingRunResult = await getRobotSystemStatus(robot.id);
    assert.equal(pendingRunResult.subsystems[3].receivedAt.toISOString(), new Date(NOW - 70_000).toISOString());
    assert.deepEqual(result.freshness, {
      evaluatedAt: new Date(NOW).toISOString(), staleAfterMs: 60_000,
    });
  });

  await t.test("history keeps historical evidence and never fills empty minutes with online", async () => {
    subsystems = [{
      id: "one", code: "one", name: "One",
      healthSamples: [
        sampleAt("ONLINE", 20 * 60_000, 20 * 60_000),
        sampleAt("ONLINE", 10 * 60_000, 12 * 60_000),
        sampleAt("OFFLINE", 5 * 60_000, 7 * 60_000),
      ],
    }];
    const result = await getRobotHeartbeatHistory(robot.id);
    const states = result.subsystems[0].states;
    assert.equal(states.length, 30);
    assert.equal(states[10], "online", "old valid observations stay in historical buckets");
    assert.equal(states[20], "no-data", "a stale heartbeat was not live even at checkedAt");
    assert.equal(states[25], "offline");
    assert.equal(states.filter(state => state === "no-data").length, 28);
  });

  const payload = () => ({
    checkedAt: "2026-09-12T11:59:00Z",
    subsystems: [{ code: "ultrasonic-sensors", state: "online" }],
  });
  await t.test("both timestamp fields reject malformed dates before any transaction", async () => {
    for (const date of ["0", "2026-02-30T12:00:00Z", "2026-09-12T11:59:00", "", 123]) {
      const badCheckedAt = { ...payload(), checkedAt: date };
      const badHeartbeat = payload();
      badHeartbeat.subsystems[0].lastHeartbeatAt = date;
      await assert.rejects(createRobotSystemStatusSnapshot(robot.id, badCheckedAt), { status: 400 });
      await assert.rejects(createRobotSystemStatusSnapshot(robot.id, badHeartbeat), { status: 400 });
    }
    const future = { ...payload(), checkedAt: "2026-09-12T12:05:00.001Z" };
    await assert.rejects(createRobotSystemStatusSnapshot(robot.id, future), { status: 400 });
    const outOfOrder = payload();
    outOfOrder.subsystems[0].lastHeartbeatAt = "2026-09-12T11:59:01Z";
    await assert.rejects(createRobotSystemStatusSnapshot(robot.id, outOfOrder), { status: 400 });
    assert.equal(transactionCalls, 0);
  });

  await t.test("equivalent timezone offsets and omitted heartbeats still pass validation", async () => {
    const withOffset = payload();
    withOffset.checkedAt = "2026-09-12T14:59:00+03:00";
    withOffset.subsystems[0].lastHeartbeatAt = "2026-09-12T11:59:00Z";
    await assert.rejects(createRobotSystemStatusSnapshot(robot.id, withOffset), error => error === reachedTransaction);
    await assert.rejects(createRobotSystemStatusSnapshot(robot.id, payload()), error => error === reachedTransaction);
    assert.equal(transactionCalls, 2);
  });
});
