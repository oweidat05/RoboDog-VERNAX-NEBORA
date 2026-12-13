const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const source = readFileSync(join(__dirname, "../assets/js/data/system-status-data.js"), "utf8");
const flush = () => new Promise(setImmediate);

function setup(allowed = true) {
  let now = Date.parse("2026-09-20T12:00:00Z");
  let snapshot = { robot: null, hasLoaded: false, isLoading: false };
  let starts = 0;
  const listeners = new Set();
  const requests = [];
  const errors = [];
  const data = {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    start() { starts++; },
  };
  const window = {
    aegironRobotData: data,
    AegironPageAccess: { ready: Promise.resolve({ allowed }) },
    aegironRobotApi: {
      getRobotSystemStatus(id) {
        return new Promise((resolve, reject) => requests.push({ id, resolve, reject }));
      },
    },
  };
  require("./support/data-errors.cjs")(window);
  vm.runInNewContext(source, {
    window,
    Date: class extends Date { static now() { return now; } },
    console: { error: (...args) => errors.push(args) },
  });
  return {
    api: window.aegironSystemStatusData,
    requests, listeners, errors,
    get starts() { return starts; },
    advance(ms) { now += ms; },
    emit(id, ready = true) {
      snapshot = { robot: id ? { id } : null, hasLoaded: ready, isLoading: !ready };
      for (const listener of [...listeners]) listener(snapshot);
    },
    resolve(index) {
      const request = requests[index];
      request.resolve({ robot: { id: request.id }, subsystems: [], events: [] });
    },
  };
}

test("health manager starts once, waits for robot readiness and shares a throttled response", async () => {
  const h = setup();
  let updates = 0;
  const listener = () => updates++;
  const unsubscribe = h.api.subscribe(listener);
  h.api.subscribe(listener);
  assert.throws(() => h.api.subscribe(null), /Subscriber must be a function/);
  h.api.start(); h.api.start();
  assert.equal(h.starts, 1);
  assert.equal(h.listeners.size, 1);
  h.emit("A", false); await flush();
  assert.equal(h.requests.length, 0);
  h.emit("A"); await flush();
  assert.equal(h.requests.length, 1);
  assert.equal(updates, 2, "selection and loading each notify once");
  h.emit("A"); await flush();
  assert.equal(h.requests.length, 1);
  h.resolve(0); await flush();
  assert.equal(h.api.getSnapshot().response.robot.id, "A");
  h.advance(9999); h.emit("A"); await flush();
  assert.equal(h.requests.length, 1);
  h.advance(1); h.emit("A"); await flush();
  assert.equal(h.requests.length, 2);
  h.resolve(1); await flush();
  unsubscribe();
  const count = updates;
  h.emit(null);
  assert.equal(updates, count);
  assert.equal(h.api.getSnapshot().response, null);
});

test("health manager coalesces robot switches and rejects a late A-B-A response", async () => {
  const h = setup(); h.api.start(); h.emit("A"); await flush();
  h.emit("B"); h.emit("A"); h.emit("A"); await flush();
  assert.equal(h.requests.length, 1);
  h.resolve(0); await flush();
  assert.equal(h.api.getSnapshot().response, null);
  assert.equal(h.requests.length, 2);
  assert.equal(h.requests[1].id, "A");
  h.resolve(1); await flush();
  assert.equal(h.api.getSnapshot().response.robot.id, "A");
  assert.equal(h.requests.length, 2);
});

test("stopping health requests clears state and ignores in-flight results across restart", async () => {
  const h = setup(); h.api.start(); h.emit("A"); await flush();
  h.api.stop(); h.api.stop();
  assert.equal(h.listeners.size, 0);
  assert.equal(h.api.getSnapshot().robot, null);
  h.api.start(); await flush();
  assert.equal(h.requests.length, 1, "restart must not overlap the pending request");
  h.resolve(0); await flush();
  assert.equal(h.api.getSnapshot().response, null);
  assert.equal(h.requests.length, 2);
  h.resolve(1); await flush();
  assert.equal(h.api.getSnapshot().response.robot.id, "A");
});

test("failed health requests clear old data, recover and isolate failing subscribers", async () => {
  const h = setup();
  h.api.subscribe(() => { throw new Error("render failure"); });
  let delivered = 0;
  h.api.subscribe(() => delivered++);
  h.api.start(); h.emit("A"); await flush(); h.resolve(0); await flush();
  h.advance(10000); h.emit("A"); await flush();
  h.requests[1].reject(new Error("network failed")); await flush();
  assert.equal(h.api.getSnapshot().response, null);
  assert.equal(h.api.getSnapshot().error.message, "network failed");
  assert.equal(h.api.getSnapshot().isLoading, false);
  h.advance(10000); h.emit("A"); await flush(); h.resolve(2); await flush();
  assert.equal(h.api.getSnapshot().response.robot.id, "A");
  assert.equal(h.api.getSnapshot().error, null);
  assert.ok(delivered > 0);
  assert.ok(h.errors.length > 0);
});

test("health manager respects denied page access, redirects and forbidden responses", async () => {
  const denied = setup(false);
  denied.api.start(); denied.emit("A"); await flush();
  assert.equal(denied.requests.length, 0);
  assert.match(denied.api.getSnapshot().error.message, /access/);
  for (const status of [null, 401, 403]) {
    const h = setup(); h.api.start(); h.emit("A"); await flush();
    if (status === null) h.requests[0].resolve(null);
    else h.requests[0].reject(Object.assign(new Error("denied"), { status }));
    await flush(); h.advance(10000); h.emit("A"); await flush();
    assert.equal(h.requests.length, 1);
    assert.equal(h.api.getSnapshot().response, null);
  }
});

test("health manager rejects responses for a different robot", async () => {
  const h = setup(); h.api.start(); h.emit("A"); await flush();
  h.requests[0].resolve({ robot: { id: "B" }, subsystems: [] }); await flush();
  assert.equal(h.api.getSnapshot().response, null);
  assert.match(h.api.getSnapshot().error.message, /different robot/);
});
