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
      querySelector(selector) {
        return selector === ".status-card-state" ? label
          : selector === ".status-card-description" ? description : null;
      },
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

test("summary rows share health labels and only show valid, current reported robot uptime", () => {
  const window = setup();
  const makeRow = (code, selector) => {
    const value = { textContent: "", dataset: {} };
    return {
      dataset: { subsystemCode: code }, value,
      querySelector: (query) => query === selector ? value : null,
    };
  };
  const rows = [
    makeRow("ai-worker", "[data-subsystem-state]"),
    makeRow("ai-worker", "[data-subsystem-state]"),
    makeRow("storage", "[data-subsystem-state]"),
    makeRow("robot-controller", "[data-subsystem-uptime]"),
  ];
  const root = { querySelectorAll: () => rows };
  const response = {
    freshness,
    subsystems: [
      { ...sample, code: "ai-worker", status: "degraded" },
      { ...sample, code: "storage", status: "offline" },
      { ...sample, code: "robot-controller", uptimeSeconds: 9318 },
    ],
  };
  const render = () => window.aegironSubsystemStatus.renderCards(root, response);
  render();
  assert.deepEqual(rows.map(row => row.value.textContent), ["Degraded", "Degraded", "Offline", "2h 35m 18s"]);
  assert.equal(rows[3].value.dataset.available, "true");
  for (const value of [null, undefined, -1, NaN, Infinity, 1.5, "100"]) {
    response.subsystems[2].uptimeSeconds = value;
    render();
    assert.equal(rows[3].value.textContent, "No Data");
    assert.equal(rows[3].value.dataset.available, "false");
  }
  response.subsystems[2].uptimeSeconds = 0;
  render();
  assert.equal(rows[3].value.textContent, "0h 0m 0s");
  response.subsystems[2].status = "offline";
  render();
  assert.equal(rows[3].value.textContent, "No Data");
  for (const subsystem of response.subsystems) subsystem.checkedAt = stamp(60_000);
  render();
  assert.ok(rows.every(row => row.value.textContent === "No Data"));
  window.aegironSubsystemStatus.renderCards(root, null);
  assert.ok(rows.every(row => row.dataset.status === "no-data"));
});

test("dashboard and live monitoring load shared health and bind summary rows to actual sources", () => {
  for (const page of ["dashboard", "live-monitoring"]) {
    const html = readFileSync(join(__dirname, "..", `${page}.html`), "utf8");
    for (const script of ["data/system-status-data.js", "components/subsystem-status.js"]) {
      assert.equal(html.split(`src="assets/js/${script}"`).length - 1, 1);
      assert.ok(html.indexOf(script) < html.indexOf(`pages/${page}.js`));
    }
    for (const code of ["robot-controller", "esp32-cam", "ai-worker", "controller-link"]) {
      assert.ok(html.includes(`data-subsystem-code="${code}"`));
    }
    assert.doesNotMatch(html, />\s*(Walking|Running|Model Inference Running|Normal|43°C|128 ms|Active)\s*</);
    assert.match(html, /<span>Current Mode<\/span>[\s\S]*?robot-info-value-unavailable[^>]*>No Data<\/dd>/);
    if (page === "dashboard") {
      assert.match(html, /data-subsystem-code="storage"/);
      assert.match(html, /<span>Robot Uptime<\/span>[\s\S]*?data-subsystem-uptime>No Data<\/dd>/);
    }
  }
});
