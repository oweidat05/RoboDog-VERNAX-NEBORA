const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const source = (path) => readFileSync(join(__dirname, "..", path), "utf8");
const apiSource = source("assets/js/api/robot-api.js");
const dataSource = source("assets/js/data/slam-map-data.js");
const componentSource = source("assets/js/components/slam-map.js");
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const NOW = Date.parse("2026-10-04T12:00:00.000Z");
const flush = () => new Promise(setImmediate);

function response(robotId = A) {
  return {
    map: {
      id: "33333333-3333-4333-8333-333333333333", robotId, source: "slam-laptop",
      messageId: "map_1", observedAt: new Date(NOW).toISOString(), receivedAt: new Date(NOW).toISOString(),
      frameId: "robot_1/map", width: 2, height: 2, resolutionM: .5,
      origin: { xM: 0, yM: 0, yawRad: 0 }, cells: [0, 50, 100, -1],
      robotPose: { xM: .5, yM: .5, yawRad: 0 }, isStale: false,
    },
    freshness: { evaluatedAt: new Date(NOW).toISOString(), staleAfterMs: 60000 },
  };
}
function apiHarness() {
  let payload = response();
  let request;
  const window = {
    location: { hostname: "localhost", href: "" }, AbortController,
    setTimeout: () => 1, clearTimeout() {},
    fetch: async (url, options) => {
      request = { url, options };
      return { status: 200, ok: true, json: async () => payload };
    },
  };
  vm.runInNewContext(apiSource, { window });
  return { api: window.aegironRobotApi, setPayload(value) { payload = value; }, get request() { return request; } };
}

test("SLAM API accepts explicit null maps and bounded grids through the authenticated latest endpoint", async () => {
  const h = apiHarness();
  const map = await h.api.getRobotSlamMap(A);
  assert.equal(map.map.robotPose.yawRad, 0);
  assert.equal(h.request.url, `http://localhost:3000/api/robots/${A}/slam/maps/latest`);
  assert.equal(h.request.options.credentials, "include");
  assert.equal(h.request.options.cache, "no-store");
  h.setPayload({ map: null, freshness: response().freshness });
  assert.equal((await h.api.getRobotSlamMap("robot/one")).map, null);
  assert.match(h.request.url, /robots\/robot%2Fone\/slam\/maps\/latest$/);
  const maximum = response();
  Object.assign(maximum.map, { width: 1024, height: 256, cells: Array(262144).fill(-1), robotPose: null,
    frameId: "a".repeat(100), messageId: "a".repeat(128), resolutionM: 1000,
    origin: { xM: 1e9, yM: -1e9, yawRad: Math.PI } });
  h.setPayload(maximum);
  assert.equal((await h.api.getRobotSlamMap(A)).map.cells.length, 262144);
});

test("SLAM API rejects malformed envelopes, unbounded allocations, invalid cells, frames, poses and timestamps", async () => {
  const h = apiHarness();
  for (const mutate of [
    (r) => delete r.map,
    (r) => r.map = [],
    (r) => r.freshness = null,
    (r) => r.freshness.staleAfterMs = 60001,
    (r) => r.freshness.evaluatedAt = "yesterday",
    (r) => r.map.width = 1025,
    (r) => r.map.width = 1.5,
    (r) => r.map.height = 0,
    (r) => Object.assign(r.map, { width: 1024, height: 1024, cells: [] }),
    (r) => r.map.cells = [0, 1, 2],
    (r) => r.map.cells = new Array(4),
    (r) => r.map.cells[0] = 101,
    (r) => r.map.cells[0] = -2,
    (r) => r.map.cells[0] = .5,
    (r) => r.map.cells[0] = "0",
    (r) => r.map.id = "map-1",
    (r) => r.map.robotId = B,
    (r) => r.map.source = "gps",
    (r) => r.map.frameId = "<img src=x onerror=alert(1)>",
    (r) => r.map.frameId = "map\n",
    (r) => r.map.frameId = "a".repeat(101),
    (r) => r.map.messageId = "a".repeat(129),
    (r) => r.map.messageId = "map/1",
    (r) => r.map.observedAt = "2026-10-04",
    (r) => r.map.receivedAt = null,
    (r) => r.map.resolutionM = 0,
    (r) => r.map.resolutionM = 1001,
    (r) => r.map.resolutionM = Infinity,
    (r) => r.map.origin.xM = 1e9 + 1,
    (r) => r.map.origin.yawRad = Math.PI + .001,
    (r) => r.map.robotPose = {},
    (r) => r.map.robotPose.yM = NaN,
    (r) => r.map.isStale = "false",
  ]) {
    const invalid = response(); mutate(invalid); h.setPayload(invalid);
    await assert.rejects(h.api.getRobotSlamMap(A), (error) => error.code === "INVALID_SLAM_MAP_RESPONSE");
  }
});

function dataHarness(access = Promise.resolve({ allowed: true })) {
  let now = NOW, snapshot = { robot: null, hasLoaded: false, isLoading: false };
  let starts = 0, timerId = 0;
  const requests = [], listeners = new Set(), timers = new Map(), logged = [];
  const window = {
    AegironPageAccess: { ready: access },
    setInterval(callback) { const id = ++timerId; timers.set(id, callback); return id; },
    clearInterval(id) { timers.delete(id); },
    aegironRobotData: {
      getSnapshot: () => snapshot,
      subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
      start() { starts++; },
    },
    aegironRobotApi: {
      getRobotSlamMap(id) { return new Promise((resolve, reject) => requests.push({ id, resolve, reject })); },
    },
  };
  require("./support/data-errors.cjs")(window);
  const context = { window, Date: class extends Date { static now() { return now; } }, console: { error: (...args) => logged.push(args) } };
  vm.runInNewContext(dataSource, context);
  return {
    data: window.aegironSlamMapData, requests, listeners, timers, logged, get starts() { return starts; },
    reload() { vm.runInNewContext(dataSource, context); },
    emit(id, ready = true) {
      snapshot = { robot: id ? { id } : null, hasLoaded: ready, isLoading: !ready };
      for (const listener of [...listeners]) listener(snapshot);
    },
    tick(ms = 10000) { now += ms; for (const callback of [...timers.values()]) callback(); },
    resolve(index, value = response(requests[index].id)) { requests[index].resolve(value); },
  };
}

test("SLAM data waits for page authorization and robot readiness, polls without overlapping, and copies immutable cells", async () => {
  let allow;
  const h = dataHarness(new Promise((resolve) => allow = resolve));
  h.data.start(); h.data.start(); h.reload();
  assert.equal(h.starts, 1);
  assert.equal(h.listeners.size, 1);
  assert.throws(() => h.data.subscribe(null), /Subscriber/);
  h.emit(A, false); await flush();
  assert.equal(h.requests.length, 0);
  h.emit(A); await flush();
  assert.equal(h.requests.length, 0);
  allow({ allowed: true }); await flush();
  assert.equal(h.requests.length, 1);
  h.tick(); h.tick(); await flush();
  assert.equal(h.requests.length, 1);
  const payload = response(); h.resolve(0, payload); await flush();
  const snapshot = h.data.getSnapshot();
  payload.map.cells[0] = 100; payload.map.origin.xM = 99;
  assert.equal(snapshot.response.map.cells[0], 0);
  assert.equal(snapshot.response.map.origin.xM, 0);
  assert.ok(Object.isFrozen(snapshot.response.map.cells));
  assert.ok(Object.isFrozen(snapshot.response.map.robotPose));
  assert.ok(Object.isFrozen(snapshot.response.map));
  h.tick(); await flush();
  assert.equal(h.requests.length, 2);
});

test("SLAM data clears on selection, coalesces switches, and rejects late A-B-A results", async () => {
  const h = dataHarness(); h.data.start(); h.emit(A); await flush();
  h.resolve(0); await flush();
  h.tick(); await flush();
  h.emit(B); assert.equal(h.data.getSnapshot().response, null);
  h.emit(A); h.emit(A); await flush();
  assert.equal(h.requests.length, 2);
  h.resolve(1); await flush();
  assert.equal(h.data.getSnapshot().response, null);
  assert.equal(h.requests.length, 3);
  assert.equal(h.requests[2].id, A);
  h.resolve(2); await flush();
  assert.equal(h.data.getSnapshot().response.map.robotId, A);
  h.emit(null);
  assert.equal(h.data.getSnapshot().response, null);
});

test("SLAM data stops and ignores pending results across restart", async () => {
  const h = dataHarness(); h.data.start(); h.emit(A); await flush();
  h.data.stop(); h.data.stop();
  assert.equal(h.timers.size, 0);
  assert.equal(h.listeners.size, 0);
  assert.equal(h.data.getSnapshot().robot, null);
  h.data.start(); await flush();
  assert.equal(h.requests.length, 1);
  h.resolve(0); await flush();
  assert.equal(h.data.getSnapshot().response, null);
  assert.equal(h.requests.length, 2);
  h.resolve(1); await flush();
  assert.equal(h.data.getSnapshot().response.map.robotId, A);
});

test("SLAM data clears failures, allows retry, isolates subscribers and rejects another robot's map", async () => {
  const h = dataHarness(); let notifications = 0;
  h.data.subscribe(() => { throw new Error("render failed"); });
  const unsubscribe = h.data.subscribe(() => notifications++);
  h.data.start(); h.emit(A); await flush(); h.resolve(0); await flush();
  h.tick(); await flush(); h.requests[1].reject(new Error("Network unavailable")); await flush();
  assert.equal(h.data.getSnapshot().response, null);
  assert.equal(h.data.getSnapshot().error.message, "Network unavailable");
  void h.data.refresh(); await flush(); h.resolve(2, response(B)); await flush();
  assert.match(h.data.getSnapshot().error.message, /different robot/);
  void h.data.refresh(); await flush(); h.resolve(3, { map: null, freshness: response().freshness }); await flush();
  assert.equal(h.data.getSnapshot().response.map, null);
  assert.equal(h.data.getSnapshot().error, null);
  assert.ok(h.logged.length > 0); assert.ok(notifications > 0);
  unsubscribe(); const previous = notifications; h.emit(null);
  assert.equal(notifications, previous);
});

test("SLAM data stops requests and clears data after denied access or 401/403", async () => {
  const denied = dataHarness(Promise.resolve({ allowed: false }));
  denied.data.start(); denied.emit(A); await flush();
  assert.equal(denied.requests.length, 0);
  assert.equal(denied.timers.size, 0);
  assert.equal(denied.data.getSnapshot().accessBlocked, true);
  for (const status of [null, 401, 403]) {
    const h = dataHarness(); h.data.start(); h.emit(A); await flush(); h.resolve(0); await flush();
    h.tick(); await flush();
    if (status === null) h.resolve(1, null);
    else h.requests[1].reject(Object.assign(new Error("Access denied"), { status }));
    await flush(); h.tick(); void h.data.refresh(); h.emit(B); await flush();
    assert.equal(h.requests.length, 2);
    assert.equal(h.timers.size, 0);
    assert.equal(h.data.getSnapshot().response, null);
    assert.equal(h.data.getSnapshot().accessBlocked, true);
  }
});

function componentHarness() {
  const window = {};
  vm.runInNewContext(componentSource, { window, Uint8ClampedArray });
  return { window, component: window.aegironSlamMap };
}
function fakePanel() {
  const context = { arcs: 0, images: 0, createImageData(w, h) { return { data: new Uint8ClampedArray(w * h * 4) }; },
    putImageData() {}, drawImage() { this.images++; }, beginPath() {}, arc() { this.arcs++; },
    fill() {}, stroke() {}, moveTo() {}, lineTo() {}, closePath() {} };
  const selectors = ["canvas", "message", "error", "refresh", "state", "observed", "received", "grid", "resolution", "frame", "origin", "pose", "note"];
  const elements = Object.fromEntries(selectors.map((name) => [name, {
    hidden: false, textContent: "", attributes: {}, addEventListener() {},
    setAttribute(key, value) { this.attributes[key] = value; }, removeAttribute(key) { delete this.attributes[key]; },
    getContext: () => context,
    set innerHTML(_) { throw new Error("Metadata must be rendered as text."); },
  }]));
  return { dataset: {}, elements, context, querySelector(selector) { return elements[selector.match(/data-slam-map-(.*)\]/)[1]]; } };
}

test("occupancy pixels flip bottom-left row-major cells to positive Y up and preserve all classes", () => {
  const { component } = componentHarness();
  const pixels = component.createPixels(response().map);
  assert.deepEqual([...pixels.slice(0, 4)], [17, 20, 22, 255], "top-left is occupied");
  assert.deepEqual([...pixels.slice(4, 8)], [102, 131, 153, 255], "top-right is unknown");
  assert.deepEqual([...pixels.slice(8, 12)], [240, 243, 245, 255], "bottom-left is free");
  assert.deepEqual([...pixels.slice(12, 16)], [129, 132, 134, 255], "bottom-right is uncertain");
  assert.throws(() => component.createPixels({ width: 1e9, height: 1e9, cells: [] }), /invalid or too large/);
  assert.throws(() => component.createPixels({ width: 2, height: 2, cells: new Array(4) }), /invalid occupancy/);
});

test("pose transform honors origin translation, rotation, resolution, zero yaw, null and outside bounds", () => {
  const { component } = componentHarness(); const map = response().map;
  let pose = component.getPoseInGrid(map);
  assert.equal(pose.xCells, 1); assert.equal(pose.yCells, 1); assert.equal(pose.yawRad, 0);
  Object.assign(map, { width: 4, height: 2, origin: { xM: 10, yM: 20, yawRad: Math.PI / 2 }, robotPose: { xM: 9.5, yM: 21, yawRad: 0 } });
  pose = component.getPoseInGrid(map);
  assert.ok(Math.abs(pose.xCells - 2) < 1e-12);
  assert.ok(Math.abs(pose.yCells - 1) < 1e-12);
  assert.equal(pose.yawRad, -Math.PI / 2);
  map.robotPose = null; assert.equal(component.getPoseInGrid(map), null);
  map.origin = { xM: 0, yM: 0, yawRad: 0 };
  for (const xM of [-.01, 2]) {
    map.robotPose = { xM, yM: 0, yawRad: 0 }; assert.equal(component.getPoseInGrid(map), null);
  }
});

test("freshness expires by the older timestamp and server stale flag", () => {
  const { component } = componentHarness(); const map = response().map;
  assert.equal(component.isFresh(map, NOW + 59999), true);
  assert.equal(component.isFresh(map, NOW + 60000), false);
  map.observedAt = new Date(NOW - 60000).toISOString();
  assert.equal(component.isFresh(map, NOW), false);
  map.observedAt = new Date(NOW).toISOString(); map.receivedAt = new Date(NOW - 60000).toISOString();
  assert.equal(component.isFresh(map, NOW), false);
  map.receivedAt = new Date(NOW).toISOString(); map.isStale = true;
  assert.equal(component.isFresh(map, NOW), false);
  assert.equal(component.isFresh(null, NOW), false);
  for (const invalidThreshold of [0, -1, NaN, Infinity]) {
    map.isStale = false;
    assert.equal(component.isFresh(map, NOW, invalidThreshold), false);
  }
});

test("render labels expired maps as saved, removes pose, preserves timestamp, renders literal frame, and displays retry errors", () => {
  const { window, component } = componentHarness(); const panel = fakePanel();
  window.document = { createElement: () => ({ getContext: () => panel.context }) };
  const snapshot = { robot: { id: A }, response: response(), hasLoaded: true, isLoading: false, error: null, accessBlocked: false };
  snapshot.response.map.frameId = "<script>alert(1)</script>";
  component.render(panel, snapshot, NOW);
  assert.equal(panel.dataset.mapState, "fresh");
  assert.equal(panel.context.arcs, 1);
  assert.equal(panel.elements.frame.textContent, "<script>alert(1)</script>");
  assert.match(panel.elements.pose.textContent, /yaw 0 rad/);
  component.render(panel, snapshot, NOW + 60000);
  assert.equal(panel.dataset.mapState, "saved");
  assert.equal(panel.elements.state.textContent, "SAVED MAP");
  assert.equal(panel.context.arcs, 1, "expired render must not draw a new marker");
  assert.equal(panel.context.images, 2, "expired render replaces the image to remove the old marker");
  assert.equal(panel.elements.pose.textContent, "Hidden — map is saved");
  assert.equal(panel.elements.observed.attributes.datetime, snapshot.response.map.observedAt);
  assert.equal(panel.elements.canvas.hidden, false);
  component.render(panel, { ...snapshot, response: null, error: { message: "Connection failed", status: null } }, NOW);
  assert.equal(panel.elements.canvas.hidden, true);
  assert.equal(panel.elements.canvas.width, 1);
  assert.equal(panel.elements.error.textContent, "Connection failed");
  assert.equal(panel.elements.error.hidden, false);
  assert.equal(panel.elements.refresh.textContent, "Retry map");
  assert.equal(panel.elements.refresh.disabled, false);
  component.render(panel, { ...snapshot, response: { map: null, freshness: response().freshness } }, NOW);
  assert.match(panel.elements.message.textContent, /No SLAM map available for this robot/);
  assert.equal(panel.elements.observed.textContent, "—");
});

test("both pages load one shared SLAM component and preserve their separate GPS panels", () => {
  for (const page of ["dashboard.html", "live-monitoring.html"]) {
    const html = source(page);
    for (const file of ["assets/js/data/slam-map-data.js", "assets/js/components/slam-map.js", "components/slam-map.html"]) {
      assert.equal(html.split(file).length - 1, 1);
    }
    assert.match(html, /data-gps-map-button/);
    assert.match(html, /data-gps-field="latitude"/);
  }
  assert.match(source("components/slam-map.html"), /aria-label="Map legend"/);
  assert.match(source("components/slam-map.html"), /Local map coordinates in meters/);
});

test("shared component mounts once across repeated load events and clears on pagehide", () => {
  const panel = fakePanel();
  const documentEvents = new Map(), pageEvents = new Map(), timers = new Map();
  let starts = 0, stops = 0, subscriptions = 0, timerId = 0, listener;
  let snapshot = { robot: { id: A }, response: response(), hasLoaded: true, isLoading: false, error: null };
  const window = {
    document: { querySelectorAll: () => [panel], createElement: () => ({ getContext: () => panel.context }),
      addEventListener(name, handler) { documentEvents.set(name, handler); } },
    addEventListener(name, handler) { pageEvents.set(name, handler); },
    setInterval(callback) { const id = ++timerId; timers.set(id, callback); return id; },
    clearInterval(id) { timers.delete(id); },
    aegironSlamMapData: {
      getSnapshot: () => snapshot,
      subscribe(handler) { subscriptions++; listener = handler; return () => { listener = null; }; },
      start() { starts++; },
      stop() { stops++; snapshot = { robot: null, response: null, hasLoaded: false, isLoading: false, error: null }; listener?.(snapshot); },
      refresh() {},
    },
  };
  const context = { window, Uint8ClampedArray, Date: class extends Date { static now() { return NOW; } } };
  vm.runInNewContext(componentSource, context);
  documentEvents.get("component:loaded")({ detail: { name: "slam-map" } });
  documentEvents.get("component:loaded")({ detail: { name: "slam-map" } });
  vm.runInNewContext(componentSource, context);
  assert.equal(starts, 1); assert.equal(subscriptions, 1); assert.equal(timers.size, 1);
  assert.equal(panel.elements.canvas.hidden, false);
  pageEvents.get("pagehide")();
  assert.equal(stops, 1); assert.equal(listener, null); assert.equal(timers.size, 0);
  assert.equal(panel.elements.canvas.hidden, true);
  pageEvents.get("pageshow")();
  assert.equal(starts, 2); assert.equal(subscriptions, 2); assert.equal(timers.size, 1);
});

test("fresh maps without a pose or with an outside pose keep the grid visible without a marker", () => {
  const { window, component } = componentHarness(); const panel = fakePanel();
  window.document = { createElement: () => ({ getContext: () => panel.context }) };
  const snapshot = { robot: { id: A }, response: response(), hasLoaded: true, isLoading: false, error: null };
  snapshot.response.map.robotPose = null;
  component.render(panel, snapshot, NOW);
  assert.equal(panel.elements.pose.textContent, "Not supplied");
  assert.equal(panel.elements.canvas.hidden, false); assert.equal(panel.context.arcs, 0);
  snapshot.response = response(); snapshot.response.map.robotPose.xM = 100;
  component.render(panel, snapshot, NOW);
  assert.equal(panel.elements.pose.textContent, "Outside saved map");
  assert.equal(panel.elements.canvas.hidden, false); assert.equal(panel.context.arcs, 0);
});
