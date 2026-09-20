const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");
const root = join(__dirname, "..");
const source = (name) => readFileSync(join(root, "assets/js", name), "utf8");
async function flush() {
  for (let i = 0; i < 80; i++) await Promise.resolve();
}
function setup(page, allowed = true) {
  let now = Date.now();
  let quality = 92;
  let failure = null;
  let nextTimer = 0;
  const errors = [];
  const timers = new Map();
  const calls = {
    robots: 0,
    latest: 0,
    history: 0,
    samples: 0,
    status: 0,
    heartbeat: 0,
  };
  class Clock extends Date {
    constructor(...args) {
      super(...(args.length ? args : [now]));
    }
    static now() {
      return now;
    }
  }
  const node = () => ({
    textContent: "",
    dataset: {},
    attributes: {},
    setAttribute(k, v) {
      this.attributes[k] = v;
    },
  });
  const label = node();
  const code = node();
  const icon = node();
  const header = {
    querySelector: (selector) =>
      ({
        "[data-system-connection-label]": label,
        "[data-system-robot-code]": code,
        "[data-system-connection-icon]": icon,
      })[selector],
  };
  const healthCodes = ["robot-controller", "esp32-cam", "ai-worker", "controller-link"];
  const statusCards = healthCodes.map((code) => {
    const label = node();
    const description = node();
    return {
      dataset: { subsystemCode: code }, label, description,
      querySelector(selector) {
        return selector === ".status-card-state" ? label
          : selector === ".status-card-description" ? description : null;
      },
    };
  });
  const document = {
    querySelector: (selector) =>
      selector === "[data-system-meta-container]" ? header : null,
    querySelectorAll: (selector) =>
      selector === "[data-system-meta-container]" ? [header]
        : page === "dashboard" && selector === "[data-subsystem-code]" ? statusCards : [],
    getElementById() {
      return null;
    },
    addEventListener() {},
  };
  const robots = [
    { id: "a", code: "Robot A" },
    { id: "b", code: "Robot B" },
  ];
  const api = {
    async getRobots() {
      calls.robots++;
      if (failure === "robots") throw Error("offline");
      return robots;
    },
    async getLatestRobotTelemetry(id) {
      calls.latest++;
      if (failure === "latest") throw Error("offline");
      const timestamp = new Clock().toISOString();
      const metadata = {
        observedAt: timestamp,
        receivedAt: timestamp,
        isStale: false,
      };
      return {
        freshness: { staleAfterMs: 60000 },
        telemetry: {
          id: calls.latest,
          robotId: id,
          communication: { qualityPercentage: quality },
          distanceSensors: { frontCm: 55 },
          fieldMetadata: {
            communication: { qualityPercentage: metadata },
            distanceSensors: { frontCm: metadata },
          },
        },
      };
    },
    async getRobotTelemetryHistory() {
      calls.history++;
      return { samples: [] };
    },
    async getRobotTelemetrySamples(_id, range, page, pageSize) {
      calls.samples++;
      return {
        range,
        page,
        pageSize,
        totalCount: 0,
        totalPages: 0,
        snapshot: "snapshot",
        samples: [],
      };
    },
    async getRobotSystemStatus(id) {
      calls.status++;
      if (failure === "status") throw Error("health unavailable");

      const timestamp = new Clock().toISOString();

      return {
        robot: robots.find((robot) => robot.id === id),
        freshness: {
          evaluatedAt: timestamp,
          staleAfterMs: 60_000,
        },
        events: [],
        subsystems: [
          {
            id: "distance-" + id,
            code: "ultrasonic-sensors",
            name: "Distance Sensors",
            status: "online",
            isStale: false,
            checkedAt: timestamp,
            receivedAt: timestamp,
            lastHeartbeatAt: timestamp,
          },
          ...healthCodes.map((code) => ({
            id: code + "-" + id, code, name: code, status: "online",
            isStale: false, checkedAt: timestamp, receivedAt: timestamp,
            lastHeartbeatAt: timestamp, latencyMs: 12,
          })),
        ],
      };
    },
    async getRobotHeartbeatHistory() {
      calls.heartbeat++;
      if (failure === "heartbeat") throw Error("history unavailable");
      return {
        windowStart: new Clock(now - 30 * 60_000).toISOString(),
        windowEnd: new Clock().toISOString(),
        subsystems: healthCodes.map((code) => ({ code, states: Array(30).fill("online") })),
      };
    },
  };
  const window = {
    aegironRobotApi: api,
    AegironPageAccess: { ready: Promise.resolve({ allowed }) },
    setInterval(fn, ms) {
      timers.set(++nextTimer, { fn, ms });
      return nextTimer;
    },
    clearInterval(id) {
      timers.delete(id);
    },
  };
  const context = vm.createContext({
    window,
    document,
    Date: Clock,
    console: { error: (...args) => errors.push(args), info() {}, log() {} },
  });
  for (const name of [
    "shared/reading-utils.js",
    "shared/telemetry-history.js",
    "data/robot-data.js",
    "data/system-status-data.js",
    "components/telemetry-widgets.js",
    "components/subsystem-status.js",
    `pages/${page}.js`,
    "components/system-meta.js",
  ]) {
    vm.runInContext(source(name), context);
  }

  return {
    context,
    window,
    calls,
    label,
    code,
    errors,
    timers,
    api,
    statusCards,

    run: (code) => vm.runInContext(code, context),

    quality(value) {
      quality = value;
    },

    fail(value) {
      failure = value;
    },

    async tick(ms = 5000) {
      now += ms;

      for (const timer of [...timers.values()]) {
        if (timer.ms === ms) {
          timer.fn();
        }
      }

      await flush();
    },
  };
}

for (const page of ["dashboard", "system-status"]) {
  const currentStates = (h) => page === "dashboard"
    ? h.statusCards.map((card) => card.dataset.status)
    : JSON.parse(h.run("JSON.stringify(systemStatusData.subsystems.filter(s => s.code !== 'ultrasonic-sensors').map(s => s.status))"));

  test(`${page} uses one health request per cycle and expires cached status without requesting more data`, async () => {
    const h = setup(page); await flush();
    assert.equal(h.calls.status, 1);
    assert.deepEqual(currentStates(h), Array(4).fill("online"));
    await h.tick(); assert.equal(h.calls.status, 1);
    await h.tick(); assert.equal(h.calls.status, 2);
    assert.equal(h.calls.heartbeat, page === "system-status" ? 2 : 0);
    await h.tick(60_000); await h.tick(1000);
    assert.equal(h.calls.status, 2, "local expiry must not fetch status");
    assert.deepEqual(currentStates(h), Array(4).fill("no-data"));
    if (page === "system-status") {
      assert.equal(h.run("systemStatusData.metrics.averageLatency"), "—");
      assert.equal(h.run("systemStatusData.subsystems.find(s => s.code === 'robot-controller').heartbeatStates.filter(s => s === 'online').length"), 30);
    }
    assert.equal(h.errors.length, 0);
  });

  test(`${page} cannot revive cached live health after a failed request and recovers with a new response`, async () => {
    const h = setup(page); await flush();
    h.fail("status"); await h.tick(); await h.tick();
    assert.deepEqual(currentStates(h), Array(4).fill("no-data"));
    await h.tick(1000);
    assert.deepEqual(currentStates(h), Array(4).fill("no-data"));
    h.fail(null); await h.tick(); await h.tick();
    assert.deepEqual(currentStates(h), Array(4).fill("online"));
    assert.equal(h.errors.length, 0);
  });

  test(`${page} clears live health when its manager stops and reloads on restart`, async () => {
    const h = setup(page); await flush();
    h.window.aegironSystemStatusData.stop();
    assert.deepEqual(currentStates(h), Array(4).fill("no-data"));
    await h.tick(1000);
    assert.deepEqual(currentStates(h), Array(4).fill("no-data"));
    assert.equal(h.calls.status, 1);
    h.window.aegironSystemStatusData.start(); await flush();
    assert.deepEqual(currentStates(h), Array(4).fill("online"));
    assert.equal(h.calls.status, 2);
    assert.equal(h.errors.length, 0);
  });
}

test("heartbeat failure clears history without changing fresh health and history returns on recovery", async () => {
  const h = setup("system-status"); await flush();
  const row = "systemStatusData.subsystems.find(s => s.code === 'robot-controller')";
  assert.equal(h.run(`${row}.heartbeatStates.length`), 30);
  h.fail("heartbeat"); await h.tick(); await h.tick();
  assert.equal(h.run(`${row}.status`), "online");
  assert.equal(h.run(`${row}.heartbeatStates.length`), 0);
  h.fail(null); await h.tick(); await h.tick();
  await h.tick(1000);
  assert.equal(h.run(`${row}.heartbeatStates.length`), 30);
  assert.equal(h.errors.length, 0);
});

for (const page of [
  "dashboard",
  "telemetry",
  "system-status",
  "live-monitoring",
]) {
  test(`${page} and header share one latest request per cycle and the selected robot`, async () => {
    const h = setup(page);
    await flush();
    assert.equal(h.calls.robots, 1);
    assert.equal(h.calls.latest, 1);
    assert.equal(h.label.textContent, "Strong");
    assert.equal([...h.timers.values()].filter((t) => t.ms === 5000).length, 1);
    if (page === "dashboard")
      assert.equal(
        h.run(
          "dashboardState.telemetry === window.aegironRobotData.getSnapshot().telemetry",
        ),
        true,
      );
    if (page === "telemetry") {
      assert.equal(
        h.run(
          "telemetryState.latest === window.aegironRobotData.getSnapshot().telemetry",
        ),
        true,
      );
      assert.equal(h.calls.history, 1);
      assert.equal(h.calls.samples, 1);
    }
    if (page === "system-status")
      assert.equal(
        h.run("systemStatusData.subsystems[0].detailValue"),
        "55 cm (Front)",
      );
    h.quality(20);
    await h.tick();
    assert.equal(h.calls.robots, 2);
    assert.equal(h.calls.latest, 2);
    assert.equal(h.label.textContent, "Weak");
    if (page === "system-status") {
      assert.equal(h.calls.status, 1);
      await h.tick();
      assert.equal(h.calls.status, 2);
    }
    h.window.aegironRobotData.selectRobot("b");
    await flush();
    assert.equal(h.code.textContent, "Robot B");
    const state =
      page === "dashboard"
        ? "dashboardState"
        : page === "telemetry"
          ? "telemetryState"
          : "systemStatusData";
    assert.equal(
      h.run(
        page === "live-monitoring"
          ? "window.aegironRobotData.getSnapshot().robot.id"
          : `${state}.robot.id`,
      ),
      "b",
    );
    assert.equal(h.errors.length, 0);
  });

  test(`${page} does not fetch page data before access is granted`, async () => {
    const h = setup(page, false);
    await flush();
    assert.equal(
      Object.values(h.calls).reduce((sum, value) => sum + value, 0),
      0,
    );
    assert.equal(h.label.textContent, "No Data");
    assert.equal(h.errors.length, 0);
  });
}

test("a failed latest request hides live values without losing independently loaded history or health", async () => {
  for (const page of ["telemetry", "system-status"]) {
    const h = setup(page);
    await flush();
    h.fail("latest");
    await h.tick();
    assert.equal(h.label.textContent, "No Data");
    assert.equal(h.code.textContent, "Robot A");
    if (page === "telemetry") {
      assert.equal(h.run("telemetryState.latest"), null);
      assert.equal(h.calls.history, 2);
    } else {
      assert.equal(h.run("systemStatusData.subsystems[0].status"), "online");
      assert.equal(h.run("systemStatusData.subsystems[0].detailValue"), "—");
    }
    h.fail("robots");
    await h.tick();
    assert.equal(h.code.textContent, "—");
    const state = page === "telemetry" ? "telemetryState" : "systemStatusData";
    assert.equal(h.run(`${state}.robot`), null);
    h.fail(null);
    await h.tick();
    assert.equal(h.label.textContent, "Strong");
  }
});

test("migrated pages load the manager before page code and contain no duplicate current-data requests", () => {
  for (const page of [
    "dashboard",
    "telemetry",
    "system-status",
    "live-monitoring",
  ]) {
    const html = readFileSync(join(root, page + ".html"), "utf8");
    assert.ok(
      html.indexOf("assets/js/data/robot-data.js") <
        html.indexOf(`assets/js/pages/${page}.js`),
    );
    assert.doesNotMatch(
      source(`pages/${page}.js`),
      /\bgetRobots\s*\(|\bgetLatestRobotTelemetry\s*\(/,
    );
  }
});
