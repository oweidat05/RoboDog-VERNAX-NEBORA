const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const pageSource = readFileSync(
  join(__dirname, "../assets/js/pages/system-status.js"),
  "utf8",
);

function createDocumentStub() {
  const elements = new Map();

  return {
    elements,
    document: {
      querySelector(selector) {
        if (!elements.has(selector)) {
          elements.set(selector, {
            innerHTML: "",
            hidden: false,
            textContent: "",
            dataset: {},
            removeAttribute(name) {
              if (name === "data-state") {
                delete this.dataset.state;
              } else {
                delete this[name];
              }
            },
          });
        }

        return elements.get(selector);
      },
    },
  };
}

test("system status renders backend text as text instead of HTML", () => {
  const { document, elements } = createDocumentStub();
  const context = vm.createContext({ document });

  vm.runInContext(pageSource, context);

  context.apiResponse = {
    robot: {
      id: "robot-1",
      code: "AEGIRON-01",
      name: "Robot",
    },
    freshness: {
      evaluatedAt: "2026-09-13T12:00:00.000Z",
    },
    subsystems: [
      {
        id: 'x" autofocus onfocus="alert(1)',
        code: "ultrasonic-sensors",
        name: '<img src=x onerror="alert(2)">',
        description: '<svg onload="alert(3)">',
        status: "degraded",
        lastHeartbeatAt: null,
        latencyMs: null,
        uptimeSeconds: null,
      },
    ],
    events: [
      {
        id: 'event" onclick="alert(4)',
        type: "degraded",
        title: "<script>alert(5)</script>",
        description: '<a href="javascript:alert(6)">event</a>',
        occurredAt: "2026-09-13T11:59:00.000Z",
        subsystem: {
          code: "ultrasonic-sensors",
          name: "Ultrasonic Sensors",
        },
      },
    ],
  };

  vm.runInContext(
    "applySystemStatusResponse(apiResponse); renderAll();",
    context,
  );

  const state = JSON.parse(
    vm.runInContext("JSON.stringify(systemStatusData)", context),
  );

  assert.equal(
    state.subsystems[0].name,
    "&lt;img src=x onerror=&quot;alert(2)&quot;&gt;",
  );
  assert.equal(
    state.events[0].title,
    "&lt;script&gt;alert(5)&lt;/script&gt;",
  );

  const renderedHtml = [...elements.values()]
    .map((element) => element.innerHTML)
    .join("\n");

  assert.doesNotMatch(renderedHtml, /<script>alert\(5\)<\/script>/);
  assert.doesNotMatch(renderedHtml, /<svg onload="alert\(3\)">/);
  assert.doesNotMatch(
    renderedHtml,
    /data-subsystem-id="x" autofocus/,
  );
});

test("missing heartbeat response clears previously displayed history", () => {
  const { document } = createDocumentStub();
  const context = vm.createContext({ document });

  vm.runInContext(pageSource, context);

  context.apiResponse = {
    freshness: {
      evaluatedAt: "2026-09-13T12:00:00.000Z",
    },
    subsystems: [
      {
        id: "subsystem-1",
        code: "ultrasonic-sensors",
        name: "Ultrasonic Sensors",
        description: "Obstacle sensing",
        status: "online",
      },
    ],
    events: [],
  };
  context.heartbeatResponse = {
    windowStart: "2026-09-13T11:30:00.000Z",
    windowEnd: "2026-09-13T12:00:00.000Z",
    subsystems: [
      {
        code: "ultrasonic-sensors",
        states: Array(30).fill("online"),
      },
    ],
  };

  vm.runInContext(
    "applySystemStatusResponse(apiResponse); applyHeartbeatHistory(heartbeatResponse); applyHeartbeatHistory(null);",
    context,
  );

  const heartbeatState = JSON.parse(
    vm.runInContext(
      "JSON.stringify({ updatedAt: systemStatusData.heartbeatUpdatedAt, states: systemStatusData.subsystems[0].heartbeatStates, labels: heartbeatTimeLabels })",
      context,
    ),
  );

  assert.equal(heartbeatState.updatedAt, null);
  assert.deepEqual(heartbeatState.states, []);
  assert.deepEqual(heartbeatState.labels, Array(7).fill("—"));
});

test("a current fault without a matching recent event stays explicit", () => {
  const { document } = createDocumentStub();
  const context = vm.createContext({ document });

  vm.runInContext(pageSource, context);

  context.apiResponse = {
    freshness: {
      evaluatedAt: "2026-09-13T12:00:00.000Z",
    },
    subsystems: [
      {
        id: "subsystem-1",
        code: "ultrasonic-sensors",
        name: "Ultrasonic Sensors",
        description: "Obstacle sensing",
        status: "degraded",
      },
    ],
    events: [
      {
        id: "event-1",
        type: "degraded",
        title: "Different subsystem fault",
        description: "Test description",
        occurredAt: "2026-09-13T11:59:00.000Z",
        subsystem: {
          code: "network-health",
          name: "Network Health",
        },
      },
    ],
  };

  vm.runInContext("applySystemStatusResponse(apiResponse)", context);

  assert.equal(
    vm.runInContext("systemStatusData.subsystems[0].lastFault", context),
    "Details unavailable",
  );
});

test("a refresh error never labels old heartbeat history as current", () => {
  const { document, elements } = createDocumentStub();
  const context = vm.createContext({
    console: {
      error() {},
    },
    document,
  });

  vm.runInContext(pageSource, context);

  context.oldHeartbeatAt = new Date(Date.now() - 125_000).toISOString();

  vm.runInContext(
    "systemStatusData.heartbeatUpdatedAt = oldHeartbeatAt; handleSystemStatusLoadError(new Error('offline'));",
    context,
  );

  const updatedHtml = elements.get("[data-heartbeat-updated]").innerHTML;
  const feedback = elements.get("[data-system-status-feedback]");

  assert.match(updatedHtml, /ago/);
  assert.doesNotMatch(updatedHtml, /\(Now\)/);
  assert.equal(feedback.dataset.state, "error");
});

test("an empty robot list clears previously displayed robot data", async () => {
  const { document } = createDocumentStub();
  const context = vm.createContext({ document });

  vm.runInContext(pageSource, context);

  context.apiResponse = {
    robot: {
      id: "robot-1",
      code: "AEGIRON-01",
      name: "Robot",
    },
    freshness: {
      evaluatedAt: "2026-09-13T12:00:00.000Z",
    },
    subsystems: [
      {
        id: "subsystem-1",
        code: "ultrasonic-sensors",
        name: "Ultrasonic Sensors",
        description: "Obstacle sensing",
        status: "online",
        latencyMs: 12,
      },
    ],
    events: [
      {
        id: "event-1",
        type: "degraded",
        title: "Test event",
        description: "Test description",
        occurredAt: "2026-09-13T11:59:00.000Z",
        subsystem: {
          code: "ultrasonic-sensors",
          name: "Ultrasonic Sensors",
        },
      },
    ],
  };
  context.heartbeatResponse = {
    windowStart: "2026-09-13T11:30:00.000Z",
    windowEnd: "2026-09-13T12:00:00.000Z",
    subsystems: [
      {
        code: "ultrasonic-sensors",
        states: Array(30).fill("online"),
      },
    ],
  };
  context.emptyApi = {
    async getRobots() {
      return [];
    },
  };

  vm.runInContext(
    "applySystemStatusResponse(apiResponse); applyHeartbeatHistory(heartbeatResponse);",
    context,
  );

  await vm.runInContext("initializeSystemStatus(emptyApi)", context);

  const state = JSON.parse(
    vm.runInContext("JSON.stringify(systemStatusData)", context),
  );
  const labels = JSON.parse(
    vm.runInContext("JSON.stringify(heartbeatTimeLabels)", context),
  );

  assert.equal(state.robot, null);
  assert.deepEqual(state.subsystems, []);
  assert.deepEqual(state.events, []);
  assert.deepEqual(state.metrics, {
    averageLatency: "—",
    uptime: "—",
  });
  assert.equal(state.heartbeatUpdatedAt, null);
  assert.deepEqual(labels, Array(7).fill("—"));
});

test("polling skips overlapping refreshes and resumes after completion", async () => {
  const { document } = createDocumentStub();
  let getRobotsCallCount = 0;
  let intervalCallback;
  let intervalDelay;
  let releaseFirstRequest;

  const firstRequest = new Promise((resolve) => {
    releaseFirstRequest = resolve;
  });

  const api = {
    getRobots() {
      getRobotsCallCount += 1;

      return getRobotsCallCount === 1
        ? firstRequest
        : Promise.resolve([]);
    },
  };

  const window = {
    aegironRobotApi: api,
    setInterval(callback, delay) {
      intervalCallback = callback;
      intervalDelay = delay;
      return 1;
    },
  };

  const context = vm.createContext({
    console,
    document,
    window,
  });

  vm.runInContext(pageSource, context);

  assert.equal(intervalDelay, 10_000);
  assert.equal(getRobotsCallCount, 1);

  intervalCallback();
  assert.equal(getRobotsCallCount, 1);

  releaseFirstRequest([]);
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));

  intervalCallback();
  assert.equal(getRobotsCallCount, 2);
});
