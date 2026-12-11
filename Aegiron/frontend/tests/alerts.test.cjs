const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const run = (context, file) => vm.runInContext(read('assets/js/' + file), context);
const flush = () => new Promise((resolve) => setImmediate(resolve));
const defer = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const alert = (id = 'alert-1') => ({ id, publicId: 'ALT-' + id, status: 'pending', severity: 'warning',
  createdAt: '2026-09-29T12:00:00Z', detection: { objectType: '<img src=x onerror=bad()>', confidence: 0.89,
    detectedAt: '2026-09-29T11:59:00Z', camera: { code: 'CAM-1', name: 'Test camera' } } });
function response(robotId = 'robot', options = {}) {
  return { robotId, evaluatedAt: '2026-09-29T12:00:01Z', page: options.page ?? 1, pageSize: options.pageSize ?? 3,
    totalCount: 1, totalPages: 1, summary: { total: 5, pending: 2, 'under-review': 1, verified: 1, 'false-positive': 1 }, alerts: [alert()] };
}
function setup({ allowed = true } = {}) {
  const timers = new Map(), requests = [], robotListeners = new Set();
  let timerId = 0, robot = { robot: { id: 'robot' } }, responder = async (id, query) => response(id, query);
  const window = { handlers: {}, location: {}, AegironPageAccess: { ready: Promise.resolve({ allowed }) },
    addEventListener(name, fn) { (this.handlers[name] ??= []).push(fn); },
    setInterval(fn) { timers.set(++timerId, fn); return timerId; }, clearInterval(id) { timers.delete(id); },
    setTimeout, clearTimeout,
    aegironRobotData: { start() {}, getSnapshot: () => robot, subscribe(fn) { robotListeners.add(fn); return () => robotListeners.delete(fn); } },
    aegironRobotApi: { getRobotAlerts: async (id, query) => { requests.push({ id, query }); return responder(id, query); } },
  };
  const context = vm.createContext({ window, structuredClone, console, Date, Blob, URL, setTimeout, clearTimeout });
  const api = window.aegironRobotApi;
  run(context, 'api/robot-api.js');
  window.aegironRobotApi = { ...window.aegironRobotApi, ...api };
  run(context, 'data/alert-data.js');
  return { window, context, timers, requests, data: window.aegironAlertData,
    respond(fn) { responder = fn; },
    select(id, error = null) { robot = { robot: id ? { id } : null, error }; robotListeners.forEach((fn) => fn(robot)); },
    tick() { timers.forEach((fn) => fn()); },
  };
}
class Node {
  constructor(document) {
    this.document = document;
    this.children = []; this.dataset = {}; this.handlers = {}; this.value = ''; this.attributes = {}; this.hidden = false;
  }
  set textContent(value) { this.text = String(value); this.children = []; }
  get textContent() { return (this.text || '') + this.children.map((child) => child.textContent).join(''); }
  set innerHTML(_) { throw Error('HTML injection attempted'); }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) {
    if (this.document && this.children.some(child => child.contains(this.document.activeElement))) {
      this.document.activeElement = this.document.body;
    }
    this.text = ''; this.children = nodes;
  }
  contains(target) { return target === this || this.children.some(child => child.contains(target)); }
  focus(options) { this.focusOptions = options; this.document.activeElement = this; }
  setAttribute(key, value) { this.attributes[key] = value; }
  addEventListener(name, fn) { this.handlers[name] = fn; }
  click() { this.handlers.click?.({}); }
  remove() {}
}
function mount(h, withPage = false) {
  const selectors = new Map(), ids = new Map(), events = {};
  const badge = new Node(), latest = new Node(), content = new Node(), recent = new Node(), total = new Node();
  total.dataset.alertSummary = 'total'; latest.querySelector = () => content;
  selectors.set('[data-alert-count]', [badge]); selectors.set('[data-alert-summary]', [total]);
  selectors.set('[data-latest-alert]', [latest]); selectors.set('[data-recent-alerts]', [recent]);
  const document = { createElement: () => new Node(document), body: new Node(),
    querySelectorAll: (key) => selectors.get(key) ?? [], querySelector: (key) => selectors.get(key)?.[0] ?? null,
    getElementById: (key) => ids.get(key), addEventListener(name, fn) { events[name] = fn; } };
  if (withPage) {
    for (const key of ['alerts-table-body', 'alerts-pagination', 'results-summary', 'alerts-filter-form', 'page-size', 'auto-refresh', 'alerts-export', 'alerts-refresh']) selectors.set('[data-' + key + ']', [new Node(document)]);
    for (const key of ['status', 'confidence', 'search', 'range']) ids.set('alert-' + key, new Node(document));
    document.querySelector('[data-page-size]').value = '10';
  }
  h.context.document = document;
  run(h.context, 'components/alert-widgets.js');
  if (withPage) run(h.context, 'pages/alerts.js');
  return { badge, latest, content, recent, total, document, events, selectors, ids };
}

test('one alert manager shares a poll, isolates snapshots and skips overlapping requests', async () => {
  const h = setup(), pending = defer(); h.respond(() => pending.promise);
  let notifications = 0; h.data.subscribe(() => notifications++);
  h.data.start(); h.data.start(); await flush(); h.tick(); h.tick();
  assert.equal(h.requests.length, 1); assert.equal(h.timers.size, 1);
  pending.resolve(response()); await flush();
  const copy = h.data.getSnapshot(); copy.response.summary.total = 900;
  assert.equal(h.data.getSnapshot().response.summary.total, 5); assert.ok(notifications > 1);
  h.data.stop(); assert.equal(h.timers.size, 0);
});

test('robot and filter changes discard late replies and coalesce the latest query', async () => {
  const h = setup(), pending = defer(); h.respond(() => pending.promise);
  h.data.start(); await flush(); h.select('other'); h.data.setQuery({ status: 'verified' });
  assert.equal(h.data.getSnapshot().response, null);
  h.respond(async (id, query) => response(id, query)); pending.resolve(response()); await flush();
  assert.equal(h.requests.length, 2); assert.equal(h.requests[1].id, 'other');
  assert.equal(h.requests[1].query.status, 'verified');
  assert.equal(h.data.getSnapshot().response.robotId, 'other'); h.data.stop();
});

test('errors clear counts and records, retries recover, pause suppresses polling, stop rejects late replies', async () => {
  const h = setup(); h.data.start(); await flush();
  h.respond(async () => { throw Error('offline'); }); await h.data.refresh();
  assert.equal(h.data.getSnapshot().response, null); assert.ok(h.data.getSnapshot().error);
  h.respond(async () => response()); await h.data.refresh(); assert.ok(h.data.getSnapshot().response);
  h.data.setAutoRefresh(false); const before = h.requests.length; h.tick(); assert.equal(h.requests.length, before);
  const pending = defer(); h.respond(() => pending.promise); void h.data.refresh(); await flush(); h.data.stop();
  pending.resolve(response()); await flush(); assert.equal(h.data.getSnapshot().response, null);
});

test('denied access and expired sessions cannot leave an alert count or continue requests', async () => {
  const denied = setup({ allowed: false }); denied.data.start(); await flush(); denied.tick();
  assert.equal(denied.requests.length, 0); denied.data.stop();
  const h = setup(); h.data.start(); await flush();
  h.respond(async () => null); await h.data.refresh(); const count = h.requests.length; h.tick();
  assert.equal(h.requests.length, count); assert.equal(h.data.getSnapshot().response, null); h.data.stop();
});

test('shared widgets render text safely, show pending plus review, and handle late sidebar loading', async () => {
  const h = setup(), ui = mount(h); await flush();
  assert.equal(ui.badge.textContent, '3'); assert.equal(ui.total.textContent, '5');
  assert.match(ui.content.textContent, /<img src=x onerror=bad\(\)>/);
  assert.match(ui.content.textContent, /89.0%/); assert.match(ui.content.textContent, /not a live detection/);
  const late = new Node(); ui.selectors.set('[data-alert-count]', [late]); ui.events['component:loaded']();
  assert.equal(late.textContent, '3');
  h.respond(async () => { throw Error('offline'); }); await h.data.refresh();
  assert.equal(late.textContent, '—'); assert.match(ui.content.textContent, /unavailable/); h.data.stop();
});

test('Alerts page uses server filters, renders shared totals and exports only its displayed page', async () => {
  const h = setup(), ui = mount(h, true); await flush();
  assert.equal(h.requests.length, 1); assert.equal(h.requests[0].query.pageSize, 10);
  const table = ui.document.querySelector('[data-alerts-table-body]');
  assert.match(table.textContent, /ALT-alert-1/); assert.equal(ui.total.textContent, '5');
  ui.ids.get('alert-status').value = 'verified'; ui.ids.get('alert-status').handlers.change(); await flush();
  assert.equal(h.requests.at(-1).query.status, 'verified'); assert.equal(ui.badge.textContent, '3');
  const downloads = []; h.context.URL = { createObjectURL(blob) { downloads.push(blob); return 'blob:test'; }, revokeObjectURL() {} };
  ui.document.querySelector('[data-alerts-export]').click();
  const csv = await downloads[0].text(); assert.match(csv, /Detected at \(UTC\)/); assert.match(csv, /89.0/);
  assert.equal(csv.split('\r\n').length, 2);
  h.data.stop();
});

test('all metadata pages include one shared alert source and migrated pages contain no demo alert records', () => {
  for (const name of ['dashboard', 'live-monitoring', 'alerts', 'telemetry', 'system-status', 'detection-details', 'user-management']) {
    const html = read(name + '.html');
    const sources = ['data/robot-data.js', 'data/alert-data.js', 'components/alert-widgets.js'];
    let previous = -1;
    for (const source of sources) { assert.equal(html.split('src="assets/js/' + source + '"').length, 2); assert.ok(html.indexOf(source) > previous); previous = html.indexOf(source); }
    if (['dashboard', 'live-monitoring', 'alerts'].includes(name)) assert.doesNotMatch(html, /ALT-2025|89%|May 20, 2025|vs yesterday/);
  }
  assert.doesNotMatch(read('assets/js/pages/alerts.js'), /MOCK_ALERT_TOTAL|baseAlertRecords/);
});

test('alert refresh restores the focused record or moves to the results summary when it disappears', async () => {
  const h = setup(), ui = mount(h, true);
  await flush();
  const table = ui.document.querySelector('[data-alerts-table-body]');
  const details = () => table.children[0].children.at(-1).children[0];
  const summary = ui.document.querySelector('[data-results-summary]');
  const request = defer();
  h.respond(() => request.promise);
  details().focus();
  h.tick();
  assert.equal(ui.document.activeElement, details(), 'Starting a periodic refresh must retain the focused link.');
  request.resolve(response());
  await flush();
  assert.equal(ui.document.activeElement, details());

  h.respond(async (id, query) => ({ ...response(id, query), alerts: [alert('replacement')] }));
  await h.data.refresh();
  assert.equal(ui.document.activeElement, summary);
  assert.equal(summary.focusOptions, undefined, 'The fallback can scroll into view.');

  const search = ui.ids.get('alert-search');
  search.focus();
  await h.data.refresh();
  assert.equal(ui.document.activeElement, search);

  details().focus();
  h.select('other');
  assert.equal(ui.document.activeElement, summary);
  await flush();
  details().focus();
  h.select(null, Object.assign(new Error('Forbidden'), { status: 403 }));
  assert.equal(ui.document.activeElement, ui.document.body);
  h.data.stop();
});

test('pagination keeps keyboard focus across refresh and only requests one valid page per click', async () => {
  const h = setup(), ui = mount(h, true);
  const page = (id, query) => ({ ...response(id, query), totalCount: 11, totalPages: 2 });
  h.respond(async (id, query) => page(id, query));
  await flush();
  await h.data.refresh();
  const navigation = ui.document.querySelector('[data-alerts-pagination]');
  const next = navigation.children.at(-1);
  next.focus();
  const pending = defer();
  h.respond(() => pending.promise);
  const before = h.requests.length;
  next.click();
  await flush();
  assert.equal(ui.document.activeElement, next);
  assert.equal(next.attributes['aria-disabled'], 'true');
  next.click();
  await flush();
  const request = h.requests.at(-1);
  assert.equal(h.requests.length, before + 1);
  assert.equal(request.query.page, 2);
  pending.resolve(page(request.id, request.query));
  await flush();
  assert.equal(ui.document.activeElement, next);
  assert.equal(next.attributes['aria-disabled'], 'true');
  assert.equal(navigation.children[0].attributes['aria-disabled'], 'false');
  h.data.stop();
});

test('previous returns to an available page when the alert list shrinks', async () => {
  const h = setup(), ui = mount(h, true);
  await flush();
  const navigation = ui.document.querySelector('[data-alerts-pagination]');
  const previous = navigation.children[0];
  for (const totalPages of [1, 0]) {
    h.respond(async (id, query) => ({ ...response(id, query), totalCount: 41, totalPages: 5 }));
    h.data.setQuery({ page: 5 });
    await flush();
    h.respond(async (id, query) => ({
      ...response(id, query), totalCount: totalPages, totalPages,
      alerts: totalPages && query.page === 1 ? [alert()] : [],
    }));
    await h.data.refresh();
    assert.equal(previous.attributes['aria-disabled'], 'false');
    previous.focus();
    const before = h.requests.length;
    previous.click();
    await flush();
    assert.equal(h.requests.length, before + 1);
    assert.equal(h.requests.at(-1).query.page, 1);
    assert.equal(ui.document.activeElement, previous);
    assert.equal(previous.attributes['aria-disabled'], 'true');
  }
  h.data.stop();
});

test('alert API encodes filters, uses session and rejects inconsistent envelopes', async () => {
  let body = response('robot', { pageSize: 20 }); const calls = [];
  const window = { location: { hostname: 'localhost' }, AbortController, setTimeout, clearTimeout,
    fetch: async (url, options) => { calls.push({ url, options }); return { ok: true, status: 200, json: async () => body }; } };
  const context = vm.createContext({ window, URLSearchParams }); run(context, 'api/robot-api.js');
  const api = window.aegironRobotApi;
  await api.getRobotAlerts('robot', { search: 'camera & 1' });
  assert.match(calls[0].url, /search=camera\+%26\+1/); assert.equal(calls[0].options.credentials, 'include');
  for (const mutate of [(x) => { x.robotId = 'other'; }, (x) => { x.summary.total = 100; },
    (x) => { x.alerts[0].detection.confidence = 89; }, (x) => { x.alerts = []; }, (x) => { x.page = 2; }]) {
    body = response('robot', { pageSize: 20 }); mutate(body);
    await assert.rejects(api.getRobotAlerts('robot'), { code: 'INVALID_ALERTS_RESPONSE' });
  }
});
