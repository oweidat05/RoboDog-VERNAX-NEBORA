const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "../assets/js");
const source = (name) => fs.readFileSync(path.join(root, name), "utf8");
const flush = async () => { for (let i = 0; i < 35; i++) await Promise.resolve(); };
const plain = (value) => JSON.parse(JSON.stringify(value));
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const robots = [{ id: "a", code: "A", name: "Robot A" }, { id: "b", code: "B", name: "Robot B" }];
const telemetry = (id) => ({ telemetry: { id }, freshness: { staleAfterMs: 60000 } });
const alerts = (id) => ({ robotId: id, alerts: [{ id: "private-" + id }], summary: { total: 1 } });

function fixture(kind, initialFailure) {
  const timers = new Map(), robotListeners = new Set(), calls = [];
  let nextTimer = 0, failure = initialFailure, robot = { robot: robots[0], hasLoaded: true, isLoading: false };
  let respond;
  const global = {
    location: { hostname: "127.0.0.1" },
    AegironPageAccess: { ready: Promise.resolve({ allowed: true }) },
    setInterval(fn) { timers.set(++nextTimer, fn); return nextTimer; },
    clearInterval(id) { timers.delete(id); },
    setTimeout, clearTimeout, AbortController,
  };
  const context = vm.createContext({ window: global, structuredClone, console });
  vm.runInContext(source("api/robot-api.js"), context);
  const api = global.aegironRobotApi;
  global.aegironRobotApi = {
    ...api,
    async getRobots() { return robots; },
    async getLatestRobotTelemetry(id) { calls.push(id); if (respond) return respond(id); if (failure) throw failure; return telemetry(id); },
    async getRobotAlerts(id) { calls.push(id); if (respond) return respond(id); if (failure) throw failure; return alerts(id); },
    async getRobotCameras(id) { calls.push(id); if (failure) throw failure; return []; },
    async getRobotSystemStatus(id) { calls.push(id); if (failure) throw failure; return { robot: { id }, subsystems: [], events: [] }; },
    async getRobotSlamMap(id) { calls.push(id); if (failure) throw failure; return { map: null, freshness: {} }; },
  };
  if (kind !== "robot") global.aegironRobotData = {
    start() {}, getSnapshot: () => robot,
    subscribe(fn) { robotListeners.add(fn); return () => robotListeners.delete(fn); },
  };
  vm.runInContext(source("data/" + kind + "-data.js"), context);
  const data = global[{
    robot: "aegironRobotData", alert: "aegironAlertData", camera: "aegironCameraData",
    "system-status": "aegironSystemStatusData", "slam-map": "aegironSlamMapData",
  }[kind]];
  return { global, api, data, calls, timers,
    fail(error) { failure = error; },
    respond(fn) { respond = fn; },
    tick() { for (const callback of [...timers.values()]) callback(); },
    select(id, error = null) {
      if (kind === "robot") data.selectRobot(id);
      else { robot = { robot: id ? robots.find((r) => r.id === id) : null, error }; for (const fn of robotListeners) fn(robot); }
    },
  };
}

const failures = [
  ...[401, 403, 404, 409, 500].map((status) => ({ label: "HTTP " + status,
    error: Object.assign(new Error("Request failed (" + status + ")."), { status }), status, code: "HTTP_ERROR" })),
  { label: "network", error: new TypeError("Failed to fetch"), status: null, code: "NETWORK_ERROR" },
  { label: "timeout", error: Object.assign(new Error("The backend request timed out."), { name: "TimeoutError", code: "REQUEST_TIMEOUT" }), status: null, code: "REQUEST_TIMEOUT" },
  { label: "abort", error: Object.assign(new Error("The request was canceled."), { name: "AbortError" }), status: null, code: "REQUEST_ABORTED" },
  { label: "malformed", error: Object.assign(new Error("The backend returned an invalid JSON response."), { name: "InvalidResponseError", code: "INVALID_JSON_RESPONSE" }), status: null, code: "INVALID_JSON_RESPONSE" },
];

for (const kind of ["robot", "alert", "camera", "system-status", "slam-map"]) {
  for (const failure of failures) {
    test(kind + " store exposes only the consistent error contract for " + failure.label, async () => {
      const h = fixture(kind, failure.error); h.data.start(); await flush();
      const snapshot = h.data.getSnapshot();
      assert.deepEqual(plain(snapshot.error), { message: failure.error.message, status: failure.status, code: failure.code });
      assert.deepEqual(plain(structuredClone(snapshot.error)), plain(snapshot.error));
      assert.equal(snapshot.isLoading, false);
      if (kind === "robot") { assert.equal(snapshot.telemetry, null); assert.equal(snapshot.freshness, null); }
      else if (kind === "camera") assert.deepEqual(plain(snapshot.cameras), []);
      else assert.equal(snapshot.response, null);
      const before = h.calls.length; h.tick(); await flush();
      if ([401, 403].includes(failure.status)) assert.equal(h.calls.length, before, "authorization failures block polling");
      h.data.stop();
    });
  }

  test(kind + " snapshots isolate error metadata from subscribers and discard internal properties", async () => {
    const error = Object.assign(new Error("Unavailable"), { status: 500, code: "INTERNAL_SERVER_ERROR", details: "not-public", cause: { password: "not-public" } });
    const h = fixture(kind, error); h.data.start(); await flush();
    const snapshot = h.data.getSnapshot();
    snapshot.error.status = 401; snapshot.error.message = "mutated"; snapshot.error.code = "MUTATED";
    assert.deepEqual(plain(h.data.getSnapshot().error), { message: "Unavailable", status: 500, code: "INTERNAL_SERVER_ERROR" });
    assert.equal(JSON.stringify(h.data.getSnapshot()).includes("not-public"), false);
    h.data.stop();
  });

  // Camera, health and map lifecycle recovery has dedicated manager suites.
  if (!["robot", "alert"].includes(kind)) continue;

  test(kind + " store clears an old error while retrying and after recovery", async () => {
    const h = fixture(kind, new TypeError("offline")); h.data.start(); await flush();
    assert.equal(h.data.getSnapshot().error.message, "offline");
    const pending = deferred(); h.respond(() => pending.promise); h.tick(); await flush();
    assert.equal(h.data.getSnapshot().error, null); assert.equal(h.data.getSnapshot().isLoading, true);
    pending.resolve(kind === "robot" ? telemetry("a") : alerts("a")); await flush();
    assert.equal(h.data.getSnapshot().error, null); assert.equal(h.data.getSnapshot().isLoading, false);
    h.data.stop();
  });

  test(kind + " store cannot publish an obsolete failure after a robot switch", async () => {
    const h = fixture(kind); const pending = deferred();
    h.respond((id) => id === "a" ? pending.promise : Promise.resolve(kind === "robot" ? telemetry(id) : alerts(id)));
    h.data.start(); await flush(); h.select("b");
    pending.reject(Object.assign(new Error("old private failure"), { status: 401 })); await flush();
    const snapshot = h.data.getSnapshot();
    assert.equal(snapshot.error, null);
    if (kind === "robot") assert.equal(snapshot.telemetry.id, "b");
    else assert.equal(snapshot.response.robotId, "b");
    h.data.stop();
  });
}

test("robot authorization failures reach AlertData as metadata and clear old private records", async () => {
  const timers = new Map(); let timerId = 0, robotFailure;
  const global = { location: { hostname: "127.0.0.1" }, AegironPageAccess: { ready: Promise.resolve({ allowed: true }) },
    setInterval(fn) { timers.set(++timerId, fn); return timerId; }, clearInterval(id) { timers.delete(id); },
    setTimeout, clearTimeout, AbortController };
  const context = vm.createContext({ window: global, structuredClone, console });
  vm.runInContext(source("api/robot-api.js"), context);
  global.aegironRobotApi = { ...global.aegironRobotApi, async getRobots() { return robots; },
    async getLatestRobotTelemetry(id) { if (robotFailure) throw robotFailure; return telemetry(id); },
    async getRobotAlerts(id) { return alerts(id); } };
  vm.runInContext(source("data/robot-data.js"), context); vm.runInContext(source("data/alert-data.js"), context);
  global.aegironAlertData.start(); await flush(); assert.ok(global.aegironAlertData.getSnapshot().response);
  robotFailure = Object.assign(new Error("Authentication required"), { status: 401 });
  for (const fn of [...timers.values()]) fn(); await flush();
  const snapshot = global.aegironAlertData.getSnapshot();
  assert.equal(snapshot.error?.status, 401); assert.equal(snapshot.response, null);
  assert.equal(snapshot.robotId, null, "expired-session snapshots must not retain a selected private robot");
  const copy = snapshot.error; copy.status = 500;
  assert.equal(global.aegironAlertData.getSnapshot().error.status, 401);
  global.aegironAlertData.stop(); global.aegironRobotData.stop();
});

test("error normalization has safe typed fallbacks without coercing opaque properties", () => {
  const h = fixture("robot");
  assert.equal(typeof h.api.normalizeDataError, "function");
  const opaque = { message: { toString() { throw Error("must not coerce"); } }, status: "401", code: { secret: "not-public" } };
  assert.deepEqual(plain(h.api.normalizeDataError(opaque, "Unavailable")), { message: "Unavailable", status: null, code: "REQUEST_ERROR" });
  assert.deepEqual(plain(h.api.normalizeDataError("Legacy message", "Unavailable")), { message: "Legacy message", status: null, code: "REQUEST_ERROR" });
});

test("API HTTP errors retain only a valid backend error code for store normalization", async () => {
  const h = fixture("robot");
  h.global.fetch = async () => ({ ok: false, status: 409, json: async () => ({ error: { message: "Already exists.", code: "CONFLICT", details: "not-public" } }) });
  await assert.rejects(h.api.getLatestRobotTelemetry("a"), (error) => error.status === 409 && error.code === "CONFLICT" && error.message === "Already exists.");
});

test("the authenticated RobotData and AlertData chain preserves a real list-request 401", async () => {
  const timers = new Map(), calls = []; let nextTimer = 0, expired = false;
  const global = { location: { hostname: "127.0.0.1", href: "" },
    AegironPageAccess: { ready: Promise.resolve({ allowed: true }) },
    setInterval(fn, ms) { timers.set(++nextTimer, { fn, ms }); return nextTimer; }, clearInterval(id) { timers.delete(id); },
    setTimeout, clearTimeout, AbortController,
    fetch: async (url) => { calls.push(url); return expired
      ? { ok: false, status: 401 }
      : { ok: true, status: 200, json: async () => ({ robots }) }; },
  };
  const context = vm.createContext({ window: global, structuredClone, console });
  vm.runInContext(source("api/robot-api.js"), context);
  global.aegironRobotApi = { ...global.aegironRobotApi,
    async getLatestRobotTelemetry(id) { return telemetry(id); }, async getRobotAlerts(id) { return alerts(id); } };
  vm.runInContext(source("data/robot-data.js"), context); vm.runInContext(source("data/alert-data.js"), context);
  global.aegironAlertData.start(); await flush();
  assert.ok(global.aegironAlertData.getSnapshot().response);
  expired = true;
  for (const timer of [...timers.values()]) if (timer.ms === 5000) timer.fn();
  await flush();
  assert.equal(global.location.href, "index.html");
  const robot = global.aegironRobotData.getSnapshot(), alert = global.aegironAlertData.getSnapshot();
  assert.deepEqual(plain(robot.error), { message: "Authentication required.", status: 401, code: "UNAUTHORIZED" });
  assert.equal(robot.robot, null); assert.deepEqual(plain(robot.robots), []); assert.equal(robot.telemetry, null);
  assert.equal(alert.error.status, 401); assert.equal(alert.response, null); assert.equal(alert.robotId, null);
  const count = calls.length;
  for (const timer of [...timers.values()]) timer.fn(); await flush();
  assert.equal(calls.length, count, "expired-session polling must remain blocked");
  global.aegironAlertData.stop(); global.aegironRobotData.stop();
});

test("Robot API keeps the legacy empty-list redirect while allowing stores to retain 401 metadata", async () => {
  const h = fixture("robot");
  h.global.fetch = async () => ({ ok: false, status: 401 });
  assert.deepEqual(plain(await h.api.getRobots()), []);
  assert.equal(h.global.location.href, "index.html");
  await assert.rejects(h.api.getRobots({ throwOnUnauthorized: true }),
    (error) => error.status === 401 && error.code === "UNAUTHORIZED");
});

test("malformed HTTP error metadata cannot stringify internal objects into a store message", async () => {
  const h = fixture("robot");
  h.global.fetch = async () => ({ ok: false, status: 500,
    json: async () => ({ error: { message: { details: "not-public" }, code: { secret: "not-public" } } }) });
  await assert.rejects(h.api.getLatestRobotTelemetry("a"), (error) => {
    const normalized = h.api.normalizeDataError(error);
    assert.deepEqual(plain(normalized), { message: "Request failed (500).", status: 500, code: "HTTP_ERROR" });
    assert.equal(JSON.stringify(normalized).includes("not-public"), false);
    return true;
  });
});

for (const status of [401, 403]) {
  test(`alert ${status} remains blocked across routine robot polls and query changes`, async () => {
    const h = fixture("alert", Object.assign(new Error("Authorization required"), { status }));
    h.data.start(); await flush();
    const original = plain(h.data.getSnapshot().error), count = h.calls.length;
    h.select("a"); h.data.setQuery({ page: 2 }); h.select("b"); h.tick(); await flush();
    const state = h.data.getSnapshot();
    assert.deepEqual(plain(state.error), original);
    assert.equal(state.robotId, null);
    assert.equal(state.response, null);
    assert.equal(state.isLoading, false);
    assert.equal(h.calls.length, count, "ordinary updates must not resume an authorization-blocked store");
    h.data.stop();
  });

  test(`robot ${status} remains blocked across a selection attempt`, async () => {
    const h = fixture("robot", Object.assign(new Error("Authorization required"), { status }));
    h.data.start(); await flush();
    const original = plain(h.data.getSnapshot().error), count = h.calls.length;
    h.select("b"); h.tick(); await flush();
    const state = h.data.getSnapshot();
    assert.deepEqual(plain(state.error), original);
    assert.equal(state.robot, null);
    assert.equal(state.telemetry, null);
    assert.equal(h.calls.length, count);
  });
}
