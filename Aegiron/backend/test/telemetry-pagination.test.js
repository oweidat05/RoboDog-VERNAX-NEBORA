import assert from "node:assert/strict";
import test from "node:test";
import {
  decodeTelemetrySnapshot,
  encodeTelemetrySnapshot,
} from "../src/utils/telemetry-pagination.js";

const robotId = "a7fed0b9-57f4-4626-8775-f5c614d7135b";
const otherRobotId = "77cf8739-0f0d-41b5-9733-9b3bab37ebd8";
const windowEnd = new Date("2026-09-13T12:00:00.000Z");
const context = { robotId, range: "1h", nowMs: windowEnd.getTime() };
const state = {
  version: 1,
  robotId,
  range: "1h",
  windowEnd: windowEnd.toISOString(),
  highWaterId: 42,
};

function rawToken(value) {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

function assertInvalid(token, overrides = {}) {
  assert.throws(
    () => decodeTelemetrySnapshot(token, { ...context, ...overrides }),
    { status: 400 },
  );
}

test("round-trips the fixed window and committed-ID boundary", () => {
  const token = encodeTelemetrySnapshot({
    robotId,
    range: "1h",
    windowEnd,
    highWaterId: 42,
  });
  assert.match(token, /^[A-Za-z0-9_-]+$/);
  assert.ok(token.length <= 1024);
  assert.deepEqual(decodeTelemetrySnapshot(token, context), {
    windowEnd,
    highWaterId: 42,
  });
});

test("an empty snapshot keeps a zero boundary", () => {
  const token = encodeTelemetrySnapshot({ ...state, windowEnd, highWaterId: 0 });
  assert.deepEqual(decodeTelemetrySnapshot(token, context), {
    windowEnd,
    highWaterId: 0,
  });
});

test("preserves its boundary when time advances or a page size changes", () => {
  const token = rawToken(state);
  for (const pageSize of [1, 25, 100]) {
    assert.deepEqual(decodeTelemetrySnapshot(token, {
      ...context,
      nowMs: context.nowMs + 60 * 60 * 1000,
      pageSize,
    }), { windowEnd, highWaterId: 42 });
  }
});

test("binds a snapshot to its robot and range, ignoring UUID letter case", () => {
  const token = rawToken(state);
  assertInvalid(token, { robotId: otherRobotId });
  assertInvalid(token, { range: "6h" });
  assert.equal(decodeTelemetrySnapshot(token, {
    ...context,
    robotId: robotId.toUpperCase(),
  }).highWaterId, 42);
});

test("rejects malformed, empty, padded, oversized and non-string tokens", () => {
  const token = rawToken(state);
  for (const value of [
    undefined, null, false, 42, [], {}, "", " ", "a", "====",
    "a".repeat(1025), `${token}=`, `${token}\n`, `${token}+`,
    Buffer.from("not json").toString("base64url"),
  ]) {
    assertInvalid(value);
  }
});

test("rejects non-object payloads, missing fields and unexpected fields", () => {
  for (const value of [null, true, 42, "snapshot", [], {}, { ...state, extra: true }]) {
    assertInvalid(rawToken(value));
  }
  for (const field of Object.keys(state)) {
    const incomplete = { ...state };
    delete incomplete[field];
    assertInvalid(rawToken(incomplete));
  }
});

test("rejects invalid versions, robot IDs and ranges", () => {
  for (const version of [0, 2, "1", null, true]) {
    assertInvalid(rawToken({ ...state, version }));
  }
  for (const invalidRobotId of [null, 42, {}, "invalid", `${robotId} `, `${robotId}\n`]) {
    assertInvalid(rawToken({ ...state, robotId: invalidRobotId }));
  }
  for (const range of [null, 1, {}, "", "7d", "constructor", "__proto__"]) {
    assertInvalid(rawToken({ ...state, range }));
  }
});

test("rejects non-integer, negative and overflowing boundaries", () => {
  for (const highWaterId of [-1, 1.5, "42", null, true, {}, 2147483648]) {
    assertInvalid(rawToken({ ...state, highWaterId }));
  }
  assert.equal(decodeTelemetrySnapshot(rawToken({
    ...state,
    highWaterId: 2147483647,
  }), context).highWaterId, 2147483647);
});

test("requires the canonical ISO timestamp emitted by the server", () => {
  for (const invalidWindowEnd of [
    null, 0, {}, "invalid", "2026-02-30T12:00:00.000Z",
    "2026-09-13", "2026-09-13T12:00:00.000",
    "2026-09-13T12:00:00Z", "2026-09-13T15:00:00.000+03:00",
  ]) {
    assertInvalid(rawToken({ ...state, windowEnd: invalidWindowEnd }));
  }
});

test("rejects a future snapshot but accepts the current millisecond", () => {
  const token = rawToken(state);
  assertInvalid(token, { nowMs: context.nowMs - 1 });
  assert.equal(decodeTelemetrySnapshot(token, context).highWaterId, 42);
});

test("rejects invalid decoder context", () => {
  const token = rawToken(state);
  for (const nowMs of [NaN, Infinity, -Infinity, "today", null]) {
    assertInvalid(token, { nowMs });
  }
  assertInvalid(token, { robotId: "invalid" });
  assertInvalid(token, { range: "7d" });
});

test("encoder refuses invalid internal boundaries and dates", () => {
  for (const overrides of [
    { highWaterId: -1 }, { highWaterId: 1.5 }, { robotId: "invalid" },
    { range: "7d" }, { windowEnd: new Date(NaN) },
  ]) {
    assert.throws(
      () => encodeTelemetrySnapshot({ ...state, windowEnd, ...overrides }),
      { status: 400 },
    );
  }
});
