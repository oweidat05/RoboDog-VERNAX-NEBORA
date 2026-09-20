const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const NOW = Date.parse("2026-09-20T12:00:00Z");
const stamp = (age) => new Date(NOW - age).toISOString();
const freshness = { staleAfterMs: 60_000 };
const sample = {
  status: "online", isStale: false, checkedAt: stamp(20_000),
  receivedAt: stamp(10_000), lastHeartbeatAt: stamp(15_000),
};
function setup() {
  const window = {};
  const context = vm.createContext({ window, Date: class extends Date { static now() { return NOW; } } });
  for (const path of ["shared/reading-utils.js", "components/subsystem-status.js"]) {
    vm.runInContext(readFileSync(join(__dirname, "../assets/js", path), "utf8"), context);
  }
  return window;
}

test("health freshness expires at the boundary and requires valid report metadata", () => {
  const read = setup().aegironReadings.getFreshHealthState;
  for (const [overrides, expected] of [
    [{}, "online"],
    [{ checkedAt: stamp(59_999) }, "online"],
    [{ checkedAt: stamp(60_000) }, "no-data"],
    [{ isStale: true }, "no-data"],
    [{ isStale: undefined }, "no-data"],
    [{ checkedAt: "invalid" }, "no-data"],
    [{ receivedAt: "invalid" }, "no-data"],
    [{ status: "unknown" }, "no-data"],
    [{ receivedAt: null }, "online"],
  ]) {
    assert.equal(read({ ...sample, ...overrides }, freshness), expected);
  }
  assert.equal(read(null, freshness), "no-data");
  assert.equal(read(sample, null), "no-data");
  assert.equal(read(sample, { staleAfterMs: 0 }), "no-data");
  assert.equal(read(sample, freshness, NaN), "no-data");
});

test("receipt bounds future device timestamps while a fresh offline report may have an old heartbeat", () => {
  const read = setup().aegironReadings.getFreshHealthState;
  assert.equal(read({ ...sample, checkedAt: stamp(-60_000), receivedAt: stamp(60_000) }, freshness), "no-data");
  for (const status of ["online", "degraded"]) {
    assert.equal(read({ ...sample, status, lastHeartbeatAt: stamp(120_000) }, freshness), "no-data");
  }
  assert.equal(read({ ...sample, status: "offline", lastHeartbeatAt: stamp(120_000) }, freshness), "offline");
  assert.equal(read({ ...sample, status: "offline", checkedAt: stamp(60_000) }, freshness), "no-data");
});

test("status cards match subsystem codes and replace old labels when data is absent", () => {
  const window = setup();
  const cards = ["camera", "worker", "controller", "missing"].map((code) => {
    const label = { textContent: "" }, description = { textContent: "" };
    return {
      dataset: { subsystemCode: code }, label, description,
      querySelector(selector) { return selector === ".status-card-state" ? label : description; },
    };
  });
  const root = { querySelectorAll: () => cards };
  window.aegironSubsystemStatus.renderCards(root, {
    freshness,
    subsystems: [
      { ...sample, code: "controller", status: "offline" },
      { ...sample, code: "worker", status: "degraded" },
      { ...sample, code: "camera", status: "online" },
    ],
  });
  assert.deepEqual(cards.map(card => card.label.textContent), ["Online", "Degraded", "Offline", "No Data"]);
  window.aegironSubsystemStatus.renderCards(root, null);
  assert.ok(cards.every(card => card.dataset.status === "no-data"));
  assert.ok(cards.every(card => card.label.textContent === "No Data"));
  assert.ok(cards.every(card => card.description.textContent === "No current status data"));
});
