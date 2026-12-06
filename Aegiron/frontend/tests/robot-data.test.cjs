const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const source = readFileSync(join(__dirname, '../assets/js/data/robot-data.js'), 'utf8');
const robots = [{ id: 'a', code: 'Robot A' }, { id: 'b', code: 'Robot B' }];
const reading = id => ({ telemetry: { id }, freshness: { staleAfterMs: 60000 } });
async function flush() { for (let i = 0; i < 30; i++) await Promise.resolve(); }
function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; }
function setup(overrides = {}, allowed = true) {
  const timers = new Map(); const calls = []; const errors = []; let nextId = 0;
  const window = {
    AegironPageAccess: { ready: Promise.resolve({ allowed }) },
    setInterval(fn, ms) { assert.equal(ms, 5000); timers.set(++nextId, fn); return nextId; },
    clearInterval(id) { timers.delete(id); },
    aegironRobotApi: {
      async getRobots() { calls.push('robots'); return robots; },
      async getLatestRobotTelemetry(id) { calls.push(id); return reading(id); },
      ...overrides,
    },
  };
  const context = vm.createContext({ window, console: { error: (...args) => errors.push(args) } });
  const api = window.aegironRobotApi;
  vm.runInContext(readFileSync(join(__dirname, '../assets/js/api/robot-api.js'), 'utf8'), context);
  window.aegironRobotApi = { ...window.aegironRobotApi, ...api };
  vm.runInContext(source, context);
  return { data: window.aegironRobotData, window, timers, calls, errors,
    tick() { for (const callback of [...timers.values()]) callback(); } };
}

test('manager starts once, shares the latest response and skips overlapping polls', async () => {
  const pending = deferred(); let requests = 0;
  const h = setup({ getLatestRobotTelemetry() { requests++; return pending.promise; } });
  const values = [];
  h.data.subscribe(snapshot => values.push(snapshot));
  h.data.start(); h.data.start(); await flush();
  assert.equal(h.timers.size, 1); assert.equal(requests, 1);
  h.tick(); h.tick(); await flush(); assert.equal(requests, 1);
  pending.resolve(reading('first')); await flush();
  assert.equal(h.data.getSnapshot().telemetry.id, 'first');
  assert.equal(h.data.getSnapshot().freshness.staleAfterMs, 60000);
  assert.equal(values.at(-1).isLoading, false);
  assert.equal(values.at(-1).telemetry.id, 'first');
});

test('manager isolates failing subscribers, deduplicates callbacks and unsubscribes', async () => {
  const h = setup(); let deliveries = 0;
  h.data.subscribe(() => { throw Error('broken widget'); });
  const listener = () => { deliveries++; };
  const unsubscribe = h.data.subscribe(listener); h.data.subscribe(listener);
  assert.throws(() => h.data.subscribe(null), /function/);
  h.data.start(); await flush();
  assert.ok(deliveries > 0); assert.equal(deliveries, h.errors.length);
  unsubscribe(); const before = deliveries;
  h.tick(); await flush(); assert.equal(deliveries, before);
});

test('manager clears failed readings, recovers and distinguishes an empty sample from a failed response', async () => {
  const h = setup(); h.data.start(); await flush();
  h.window.aegironRobotApi.getLatestRobotTelemetry = async () => { throw Error('offline'); };
  h.tick(); await flush();
  assert.equal(h.data.getSnapshot().telemetry, null);
  assert.equal(h.data.getSnapshot().freshness, null);
  assert.deepEqual(JSON.parse(JSON.stringify(h.data.getSnapshot().error)),
    { message: 'offline', status: null, code: 'REQUEST_ERROR' });
  assert.equal(h.data.getSnapshot().isLoading, false);
  h.window.aegironRobotApi.getLatestRobotTelemetry = async () => ({ telemetry: null, freshness: { staleAfterMs: 60000 } });
  h.tick(); await flush();
  assert.equal(h.data.getSnapshot().robot.id, 'a');
  assert.equal(h.data.getSnapshot().error, null);
  h.window.aegironRobotApi.getRobots = async () => [];
  h.tick(); await flush();
  assert.equal(h.data.getSnapshot().robot, null);
  assert.equal(h.data.getSnapshot().telemetry, null);
});

test('manager coalesces robot switches and ignores a superseded response', async () => {
  const pending = deferred(); const requested = [];
  const h = setup({ getLatestRobotTelemetry(id) { requested.push(id); return id === 'a' && requested.length === 1 ? pending.promise : Promise.resolve(reading(id)); } });
  h.data.start(); await flush();
  h.data.selectRobot('b'); h.data.selectRobot('a'); h.data.selectRobot('b');
  assert.equal(h.data.getSnapshot().telemetry, null);
  pending.resolve(reading('obsolete-a')); await flush();
  assert.deepEqual(requested, ['a', 'b']);
  assert.equal(h.data.getSnapshot().robot.id, 'b');
  assert.equal(h.data.getSnapshot().telemetry.id, 'b');
});

test('stop ignores late responses and restart schedules just one fresh request', async () => {
  const pending = deferred(); let requests = 0;
  const h = setup({ getLatestRobotTelemetry() { return ++requests === 1 ? pending.promise : Promise.resolve(reading('new')); } });
  h.data.start(); await flush(); h.data.stop(); h.data.stop();
  assert.equal(h.timers.size, 0);
  h.data.start(); h.data.start();
  assert.equal(h.timers.size, 1);
  pending.resolve(reading('old')); await flush();
  assert.equal(requests, 2);
  assert.equal(h.data.getSnapshot().telemetry.id, 'new');
  h.data.stop();
});

test('denied access, forbidden requests and authentication redirects stop manager polling', async () => {
  const denied = setup({}, false); denied.data.start(); await flush();
  assert.deepEqual(denied.calls, []); assert.equal(denied.timers.size, 0);
  for (const failure of [401, 403, null]) {
    const h = setup({ async getLatestRobotTelemetry() {
      if (failure === null) return null;
      const error = Error('denied'); error.status = failure; throw error;
    } });
    h.data.start(); await flush();
    assert.equal(h.timers.size, 0); assert.equal(h.data.getSnapshot().telemetry, null);
    h.data.start(); assert.equal(h.timers.size, 0);
  }
});
