const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const pageSource = readFileSync(
  join(__dirname, "../assets/js/pages/system-status.js"),
  "utf8",
);
const readingUtilsSource = readFileSync(
  join(__dirname, "../assets/js/shared/reading-utils.js"),
  "utf8",
);
function setSharedSnapshot(context, overrides = {}) {
  const snapshot = {
    robots: [],
    robot: { id: "robot-1", code: "AEGIRON-01" },
    telemetry: null,
    freshness: null,
    error: null,
    isLoading: false,
    hasLoaded: true,
    ...overrides,
  };
  context.window.aegironRobotData = { getSnapshot: () => snapshot };
  return snapshot;
}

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

test("distanceSensors selects the nearest fresh reading and hides unavailable readings", () => {
  const { document } = createDocumentStub();
  const context = vm.createContext({ document });
  context.window ??= {};

  vm.runInContext(readingUtilsSource, context);
  vm.runInContext(pageSource, context);
  const timestamp = new Date().toISOString();

  context.freshness = {
    staleAfterMs: 60_000,
  };
  context.telemetry = {
    distanceSensors: { frontCm: 50, leftCm: 5, rightCm: 25, rearCm: null },
    fieldMetadata: {
      distanceSensors: {
        frontCm: {
          isStale: false,
          observedAt: timestamp,
          receivedAt: timestamp,
        },
        leftCm: {
          isStale: true,
          observedAt: timestamp,
          receivedAt: timestamp,
        },
        rightCm: {
          isStale: false,
          observedAt: timestamp,
          receivedAt: timestamp,
        },
        rearCm: null,
      },
    },
  };
  const detail = () =>
    JSON.parse(
      vm.runInContext(
        'JSON.stringify(getSubsystemDetail({ code: "ultrasonic-sensors" }, telemetry, freshness))',
        context,
      ),
    );
  assert.deepEqual(detail(), { label: "Nearest", value: "25 cm (Right)" });

  context.telemetry.distanceSensors.frontCm = 0;
  assert.deepEqual(detail(), { label: "Nearest", value: "0 cm (Front)" });
  const distanceMetadata = context.telemetry.fieldMetadata.distanceSensors;
  const expiredTimestamp = new Date(Date.now() - 61_000).toISOString();

  distanceMetadata.frontCm.observedAt = expiredTimestamp;

  assert.deepEqual(detail(), {
    label: "Nearest",
    value: "25 cm (Right)",
  });

  distanceMetadata.rightCm.observedAt = expiredTimestamp;

  assert.deepEqual(detail(), {
    label: "Nearest",
    value: "—",
  });

  distanceMetadata.frontCm.observedAt = timestamp;
  distanceMetadata.rightCm.observedAt = timestamp;
  context.telemetry.fieldMetadata.distanceSensors.frontCm.isStale = true;
  context.telemetry.fieldMetadata.distanceSensors.rightCm.isStale = true;
  assert.deepEqual(detail(), { label: "Nearest", value: "—" });

  context.telemetry.fieldMetadata = {};
  assert.deepEqual(detail(), { label: "Nearest", value: "—" });
});

test("system status renders backend text as text instead of HTML", () => {
  const { document, elements } = createDocumentStub();
  const context = vm.createContext({ document });

  context.window ??= {};

  vm.runInContext(readingUtilsSource, context);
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
  assert.equal(state.events[0].title, "&lt;script&gt;alert(5)&lt;/script&gt;");

  const renderedHtml = [...elements.values()]
    .map((element) => element.innerHTML)
    .join("\n");

  assert.doesNotMatch(renderedHtml, /<script>alert\(5\)<\/script>/);
  assert.doesNotMatch(renderedHtml, /<svg onload="alert\(3\)">/);
  assert.doesNotMatch(renderedHtml, /data-subsystem-id="x" autofocus/);
});

test("subsystem accent styling uses the stable subsystem code", () => {
  const { document, elements } = createDocumentStub();
  const context = vm.createContext({ document });

  context.window ??= {};

  vm.runInContext(readingUtilsSource, context);
  vm.runInContext(pageSource, context);

  context.apiResponse = {
    freshness: {
      evaluatedAt: "2026-09-13T12:00:00.000Z",
    },
    subsystems: [
      {
        id: "c2f6450d-105d-488c-9a8f-ea2d780649e6",
        code: "ultrasonic-sensors",
        name: "Ultrasonic Sensors",
        description: "Obstacle sensing",
        status: "online",
        isStale: false,
      },
    ],
    events: [],
  };

  vm.runInContext(
    "applySystemStatusResponse(apiResponse); renderSubsystemHealth();",
    context,
  );

  const renderedHtml = elements.get("[data-subsystem-list]").innerHTML;

  assert.match(
    renderedHtml,
    /data-subsystem-id="c2f6450d-105d-488c-9a8f-ea2d780649e6"/,
  );
  assert.match(renderedHtml, /data-subsystem-code="ultrasonic-sensors"/);
});

test("stale or missing subsystem health never displays old latency or uptime", () => {
  const { document } = createDocumentStub();
  const context = vm.createContext({ document });

  context.window ??= {};

  vm.runInContext(readingUtilsSource, context);
  vm.runInContext(pageSource, context);

  context.apiResponse = {
    freshness: {
      evaluatedAt: "2026-09-13T12:00:00.000Z",
    },
    subsystems: [
      {
        id: "subsystem-1",
        code: "backend-server",
        name: "Backend Server",
        description: "API services",
        status: "no-data",
        isStale: true,
        latencyMs: 12,
        uptimeSeconds: 3600,
      },
    ],
    events: [],
  };

  vm.runInContext("applySystemStatusResponse(apiResponse)", context);

  const subsystem = JSON.parse(
    vm.runInContext("JSON.stringify(systemStatusData.subsystems[0])", context),
  );

  assert.equal(subsystem.status, "no-data");
  assert.equal(subsystem.detailLabel, "Latency");
  assert.equal(subsystem.detailValue, "—");
});

test("missing heartbeat response clears previously displayed history", () => {
  const { document } = createDocumentStub();
  const context = vm.createContext({ document });

  context.window ??= {};

  vm.runInContext(readingUtilsSource, context);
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

  context.window ??= {};

  vm.runInContext(readingUtilsSource, context);
  vm.runInContext(pageSource, context);
  const timestamp = new Date().toISOString();
  context.apiResponse = {
    freshness: {
      evaluatedAt: timestamp,
      staleAfterMs: 60_000,
    },
    subsystems: [
      {
        id: "subsystem-1",
        code: "ultrasonic-sensors",
        name: "Ultrasonic Sensors",
        description: "Obstacle sensing",
        status: "degraded",
        isStale: false,
        checkedAt: timestamp,
        receivedAt: timestamp,
        lastHeartbeatAt: timestamp,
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

test("a refresh error invalidates live health while preserving labeled history", () => {
  const { document, elements } = createDocumentStub();
  const context = vm.createContext({
    console: {
      error() {},
    },
    document,
  });

  context.window ??= {};

  vm.runInContext(readingUtilsSource, context);
  vm.runInContext(pageSource, context);

  context.oldHeartbeatAt = new Date(Date.now() - 125_000).toISOString();
  const timestamp = new Date().toISOString();
  const shared = setSharedSnapshot(context);
  context.apiResponse = {
    robot: shared.robot,
    freshness: {
      evaluatedAt: timestamp,
      staleAfterMs: 60_000,
    },
    subsystems: [
      {
        id: "subsystem-1",
        code: "backend-server",
        name: "Backend Server",
        description: "API services",
        status: "online",
        isStale: false,
        checkedAt: timestamp,
        receivedAt: timestamp,
        lastHeartbeatAt: timestamp,
        latencyMs: 12,
        uptimeSeconds: 3600,
      },
    ],
    events: [],
  };
  context.heartbeatResponse = {
    windowStart: new Date(Date.now() - 30 * 60_000).toISOString(),
    windowEnd: context.oldHeartbeatAt,
    subsystems: [
      {
        code: "backend-server",
        states: Array(30).fill("online"),
      },
    ],
  };

  vm.runInContext(
    "applySystemStatusResponse(apiResponse); applyHeartbeatHistory(heartbeatResponse);",
    context,
  );
  assert.equal(vm.runInContext("systemStatusData.subsystems[0].status", context), "online");
  context.statusSnapshot = { robot: shared.robot, response: null, error: "offline" };
  vm.runInContext("receiveSharedSystemStatus(statusSnapshot)", context);

  const updatedHtml = elements.get("[data-heartbeat-updated]").innerHTML;
  const feedback = elements.get("[data-system-status-feedback]");
  const state = JSON.parse(
    vm.runInContext("JSON.stringify(systemStatusData)", context),
  );

  assert.equal(state.liveStatusUnavailable, true);
  assert.equal(state.subsystems[0].status, "no-data");
  assert.equal(state.subsystems[0].heartbeat, "—");
  assert.equal(state.subsystems[0].detailValue, "—");
  assert.deepEqual(state.metrics, {
    averageLatency: "—",
    uptime: "—",
  });
  assert.match(
    elements.get("[data-health-summary]").innerHTML,
    /Overall Health: Unknown/,
  );
  assert.match(updatedHtml, /Last received/);
  assert.match(updatedHtml, /ago/);
  assert.match(updatedHtml, /data-health-state="no-data"/);
  assert.equal(feedback.dataset.state, "error");
});

test("partial refresh failures remain visible without discarding valid status", async () => {
  const { document, elements } = createDocumentStub();
  const context = vm.createContext({ document });

  context.window ??= {};

  vm.runInContext(readingUtilsSource, context);
  vm.runInContext(pageSource, context);

  const shared = setSharedSnapshot(context, { error: "telemetry unavailable" });
  context.partialApi = {
    async getRobots() {
      return [
        {
          id: "robot-1",
          code: "AEGIRON-01",
          name: "Robot",
        },
      ];
    },
    async getRobotSystemStatus() {
      const timestamp = new Date().toISOString();
      return {
        robot: {
          id: "robot-1",
          code: "AEGIRON-01",
          name: "Robot",
        },
        freshness: {
          evaluatedAt: timestamp,
          staleAfterMs: 60_000,
        },
        subsystems: [
          {
            id: "subsystem-1",
            code: "backend-server",
            name: "Backend Server",
            description: "API services",
            status: "online",
            isStale: false,
            checkedAt: timestamp,
            receivedAt: timestamp,
            lastHeartbeatAt: timestamp,
          },
        ],
        events: [],
      };
    },
    async getRobotHeartbeatHistory() {
      throw new Error("heartbeat unavailable");
    },
    async getLatestRobotTelemetry() {
      throw new Error("telemetry unavailable");
    },
  };

  context.statusSnapshot = {
    robot: shared.robot,
    response: await context.partialApi.getRobotSystemStatus(),
    error: null,
  };

  vm.runInContext("receiveSharedSystemStatus(statusSnapshot)", context);

  await vm.runInContext("loadHeartbeatHistory(partialApi)", context);

  const feedback = elements.get("[data-system-status-feedback]");
  const state = JSON.parse(
    vm.runInContext("JSON.stringify(systemStatusData)", context),
  );

  assert.equal(state.subsystems[0].status, "online");
  assert.equal(state.liveStatusUnavailable, false);
  assert.equal(state.heartbeatUpdatedAt, null);
  assert.equal(feedback.hidden, false);
  assert.equal(feedback.dataset.state, "warning");
  assert.match(feedback.textContent, /heartbeat history/);
  assert.match(feedback.textContent, /latest telemetry/);

  context.partialApi.getRobotHeartbeatHistory = async () => ({
    windowStart: "2026-09-13T11:30:00.000Z",
    windowEnd: "2026-09-13T12:00:00.000Z",
    subsystems: [
      {
        code: "backend-server",
        states: Array(30).fill("online"),
      },
    ],
  });
  shared.error = null;

  context.statusSnapshot = {
    robot: shared.robot,
    response: await context.partialApi.getRobotSystemStatus(),
    error: null,
  };

  vm.runInContext("receiveSharedSystemStatus(statusSnapshot)", context);

  await vm.runInContext("loadHeartbeatHistory(partialApi)", context);

  assert.equal(feedback.hidden, true);
  assert.equal(feedback.textContent, "");
  assert.equal(
    vm.runInContext("systemStatusData.heartbeatUpdatedAt", context),
    "2026-09-13T12:00:00.000Z",
  );
});

test("authentication failure from the shared manager clears previous live health", async () => {
  const { document, elements } = createDocumentStub();
  const context = vm.createContext({ document });

  context.window ??= {};

  vm.runInContext(readingUtilsSource, context);
  vm.runInContext(pageSource, context);

  context.previousSubsystem = {
    id: "subsystem-1",
    code: "backend-server",
    name: "Backend Server",
    description: "API services",
    status: "online",
    heartbeat: "0s ago",
    detailLabel: "Latency",
    detailValue: "12 ms",
    lastFault: "—",
    heartbeatStates: Array(30).fill("online"),
  };
  setSharedSnapshot(context);
  context.statusSnapshot = {
    robot: context.window.aegironRobotData.getSnapshot().robot,
    response: null,
    error: "Authentication required.",
    isLoading: false,
    hasLoaded: true,
  };

  vm.runInContext(
    "systemStatusData.subsystems = [previousSubsystem];",
    context,
  );

  vm.runInContext("receiveSharedSystemStatus(statusSnapshot)", context);

  const state = JSON.parse(
    vm.runInContext("JSON.stringify(systemStatusData)", context),
  );

  assert.equal(state.liveStatusUnavailable, true);
  assert.equal(state.subsystems[0].status, "no-data");
  assert.equal(state.subsystems[0].heartbeat, "—");
  assert.equal(state.subsystems[0].detailValue, "—");
  assert.match(
    elements.get("[data-health-summary]").innerHTML,
    /Overall Health: Unknown/,
  );
});

test("an empty robot list clears previously displayed robot data", async () => {
  const { document } = createDocumentStub();
  const context = vm.createContext({ document });

  context.window ??= {};

  vm.runInContext(readingUtilsSource, context);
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
  setSharedSnapshot(context, { robot: null });

  vm.runInContext(
    "applySystemStatusResponse(apiResponse); applyHeartbeatHistory(heartbeatResponse);",
    context,
  );

  vm.runInContext(
    "receiveSystemStatusSnapshot(window.aegironRobotData.getSnapshot())",
    context,
  );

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

test("heartbeat requests coalesce without fetching current health or telemetry", async () => {
  const { document } = createDocumentStub();
  let calls = 0,
    release;
  const result = {
    windowStart: "2026-09-20T12:00:00.000Z",
    windowEnd: "2026-09-20T12:30:00.000Z",
    subsystems: [],
  };
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  const api = {
    getRobots() {
      throw Error("duplicate robot request");
    },
    getLatestRobotTelemetry() {
      throw Error("duplicate latest request");
    },
    getRobotSystemStatus() {
      throw Error("duplicate health request");
    },
    getRobotHeartbeatHistory() {
      calls++;
      return calls === 1 ? pending : Promise.resolve(result);
    },
  };
  const context = vm.createContext({ document, window: {}, console });
  vm.runInContext(readingUtilsSource, context);
  vm.runInContext(pageSource, context);
  setSharedSnapshot(context);
  context.api = api;
  const first = vm.runInContext("refreshHeartbeatHistory(api)", context);
  await Promise.resolve();
  assert.equal(calls, 1);
  await vm.runInContext("refreshHeartbeatHistory(api, true)", context);
  assert.equal(calls, 1);
  release(result);
  await first;
  assert.equal(calls, 2);
});

test("late heartbeat response cannot replace the newly selected robot history", async () => {
  const { document } = createDocumentStub();
  let release;
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  const context = vm.createContext({ document, window: {}, console });
  vm.runInContext(readingUtilsSource, context);
  vm.runInContext(pageSource, context);
  const shared = setSharedSnapshot(context);
  context.api = {
    getRobotHeartbeatHistory: () => pending,
  };
  const request = vm.runInContext("loadHeartbeatHistory(api)", context);
  shared.robot = { id: "robot-2", code: "AEGIRON-02" };
  shared.isLoading = true;
  context.snapshot = shared;
  vm.runInContext("receiveSystemStatusSnapshot(snapshot)", context);
  release({
    windowStart: "2026-09-20T12:00:00.000Z",
    windowEnd: "2026-09-20T12:30:00.000Z",
    subsystems: [
      {
        code: "backend-server",
        states: Array(30).fill("online"),
      },
    ],
  });
  await request;
  assert.equal(
    vm.runInContext("systemStatusData.robot.id", context),
    "robot-2",
  );
  assert.equal(
    vm.runInContext("systemStatusData.subsystems.length", context),
    0,
  );
  assert.equal(
    vm.runInContext("systemStatusData.heartbeatUpdatedAt", context),
    null,
  );

  assert.equal(
    vm.runInContext("latestHeartbeatResponse", context),
    null,
  );
});
