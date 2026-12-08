const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const ROBOT = '00000000-0000-4000-8000-000000000001';
const ALERT = '00000000-0000-4000-8000-000000000002';
const OTHER = '00000000-0000-4000-8000-000000000003';
const USER = '00000000-0000-4000-8000-000000000004';
const REVIEW = '00000000-0000-4000-8000-000000000005';
const MEDIA = '00000000-0000-4000-8000-000000000006';
const read = (name) => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const flush = () => new Promise((resolve) => setImmediate(resolve));
const defer = () => { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; };
function result() {
  return { robot: { id: ROBOT, code: 'ROBOT-1', name: 'Robot one' }, alert: {
    id: ALERT, publicId: 'ALT-event', status: 'pending', severity: 'warning', createdAt: '2026-09-20T10:00:01Z',
    detection: { id: 'detection', publicId: 'DET-event', objectType: '<img src=x onerror=bad()>', confidence: 0, boundingBox: null,
      detectedAt: '2026-09-20T10:00:00Z', receivedAt: '2026-09-20T10:00:01Z',
      camera: { id: 'camera', code: 'CAM-1', name: 'Camera one' }, model: { name: 'Model', version: '1' },
      gps: { latitude: 0, longitude: 0, altitudeM: 0, observedAt: '2026-09-20T09:59:00Z' } },
    media: null, latestReview: null, tags: [],
  } };
}
class Node {
  constructor() { this.textContent = ''; this.value = ''; this.disabled = false; this.attributes = {}; this.dataset = {}; this.hidden = false; this.handlers = {};
    this.style = { setProperty: (key, value) => { this.attributes[key] = value; } }; }
  set innerHTML(_) { throw Error('HTML injection'); }
  setAttribute(key, value) { this.attributes[key] = value; }
  removeAttribute(key) { delete this.attributes[key]; if (key === 'href') delete this.href; if (key === 'src') delete this.src; }
  addEventListener(key, fn) { this.handlers[key] = fn; }
  click() { this.handlers.click?.(); }
}
function setup({ search = `?robotId=${ROBOT}&alertId=${ALERT}`, allowed = true, snapshot, user = { id: USER, role: 'viewer' } } = {}) {
  const nodes = new Map(), fields = new Map(), listeners = new Set(), events = {}, calls = [], writes = [], snapshots = [], urls = [], revoked = [];
  for (const key of ['detail-message', 'detail-refresh', 'detail-map', 'detail-meter', 'detail-summary', 'snapshot-frame', 'snapshot-image', 'snapshot-box', 'snapshot-label', 'snapshot-caption', 'review-status', 'review-notice', 'review-start', 'review-editor', 'review-input', 'review-count', 'review-label', 'review-help', 'review-save', 'review-verify', 'review-false']) nodes.set(`[data-${key}]`, new Node());
  for (const key of ['alert-id', 'record-id', 'created-at', 'detected-at', 'received-at', 'object', 'confidence', 'model', 'version', 'camera', 'robot', 'status', 'severity', 'gps', 'gps-at', 'altitude', 'media-message', 'media-info', 'review-info', 'review-notes', 'tags']) {
    fields.set(key, [new Node()]);
  }
  fields.get('status').push(new Node()); fields.get('confidence').push(new Node());
  let current = snapshot ?? { robots: [{ id: ROBOT }], robot: { id: ROBOT }, hasLoaded: true };
  let responder = async () => result(), snapshotResponder = async () => new Blob(['test'], { type: 'image/png' });
  let writeResponder = async () => { throw Error('No test write response'); }, badgeRefreshes = 0;
  const window = { location: { search }, AbortController, AegironPageAccess: { ready: Promise.resolve({ allowed, user }) },
    URL: { createObjectURL(blob) { const url = `blob:test-${urls.length}`; urls.push({ blob, url }); return url; }, revokeObjectURL(url) { revoked.push(url); } },
    addEventListener(key, fn) { events[key] = fn; },
    aegironAlertWidgets: { labels: { pending: 'Pending', verified: 'Verified', 'under-review': 'Under review', 'false-positive': 'False positive' }, time: (value) => value },
    aegironRobotData: { getSnapshot: () => current, start() {}, subscribe(fn) { listeners.add(fn); },
      selectRobot(id) { current = { ...current, robot: current.robots.find((robot) => robot.id === id) }; listeners.forEach((fn) => fn(current)); } },
    aegironRobotApi: { getRobotAlert: async (...args) => { calls.push(args); return responder(...args); },
      getRobotAlertSnapshot: async (...args) => { snapshots.push(args); return snapshotResponder(...args); },
      startRobotAlertReview: async (...args) => { writes.push({ method: 'start', args }); return writeResponder('start', args); },
      updateRobotAlertReview: async (...args) => { writes.push({ method: 'update', args }); return writeResponder('update', args); } },
    aegironAlertData: { refresh() { badgeRefreshes++; } },
  };
  const document = { querySelector: (key) => nodes.get(key) ?? fields.get(key.match(/^\[data-detail="(.+)"\]$/)?.[1])?.[0], querySelectorAll(key) {
    if (key === '[data-detail]') return [...fields.values()].flat();
    return fields.get(key.match(/^\[data-detail="(.+)"\]$/)?.[1]) ?? [];
  } };
  const context = vm.createContext({ window, document, URLSearchParams, console });
  vm.runInContext(read('assets/js/pages/detection-details.js'), context);
  return { nodes, fields, calls, writes, snapshots, urls, revoked, window, events, field: (key) => fields.get(key)[0], node: (key) => nodes.get(`[data-${key}]`),
    get badgeRefreshes() { return badgeRefreshes; },
    respond(fn) { responder = fn; }, respondWrite(fn) { writeResponder = fn; },
    respondSnapshot(fn) { snapshotResponder = fn; },
    type(text) { const input = nodes.get('[data-review-input]'); input.value = text; input.handlers.input(); },
    update(value) { current = value; listeners.forEach((fn) => fn(current)); } };
}
test('details display the saved event safely and preserve zero confidence, GPS and altitude', async () => {
  const h = setup(); await flush();
  assert.deepEqual(h.calls, [[ROBOT, ALERT]]);
  assert.equal(h.field('object').textContent, '<img src=x onerror=bad()>');
  assert.equal(h.field('confidence').textContent, '0.0%'); assert.equal(h.field('gps').textContent, '0.000000, 0.000000');
  assert.equal(h.field('altitude').textContent, '0 m'); assert.equal(h.field('status').dataset.reviewStatus, 'unverified');
  assert.equal(h.field('review-info').textContent, 'No review recorded');
  assert.match(h.field('media-message').textContent, /No snapshot attached/);
  assert.match(h.nodes.get('[data-detail-map]').href, /query=0%2C0/);
  assert.equal(h.nodes.get('[data-detail-meter]').attributes['aria-valuenow'], '0');
});
test('details use stored notes, tags and media metadata and never substitute a current position', async () => {
  const h = setup(); await flush();
  h.respond(async () => {
    const body = result(); body.alert.status = 'verified'; body.alert.detection.gps = null;
    body.alert.latestReview = { reviewer: 'Reviewer', decision: 'verified', notes: '<script>plain notes</script>', startedAt: '2026-09-20T10:01:00Z', completedAt: '2026-09-20T10:02:00Z' };
    body.alert.media = { mimeType: 'image/jpeg', byteSize: 512, capturedAt: '2026-09-20T10:00:00Z', previewAvailable: false };
    body.alert.tags = [{ name: 'Recorded tag' }]; return body;
  });
  h.nodes.get('[data-detail-refresh]').click(); h.nodes.get('[data-detail-refresh]').click(); await flush();
  assert.equal(h.calls.length, 2);
  assert.equal(h.field('review-notes').textContent, '<script>plain notes</script>');
  assert.equal(h.field('status').textContent, 'Verified'); assert.equal(h.field('gps').textContent, 'Not recorded');
  assert.equal(h.nodes.get('[data-detail-map]').hidden, true); assert.equal(h.nodes.get('[data-detail-map]').href, undefined);
  assert.match(h.field('media-message').textContent, /preview is unavailable/); assert.match(h.field('tags').textContent, /Recorded tag/);
});
test('invalid links and denied page access cannot make a detail request', async () => {
  for (const settings of [{ search: '' }, { search: '?robotId=bad&alertId=bad' },
    { search: `?robotId=${ROBOT}&alertId=${ALERT}&alertId=${ALERT}` }, { allowed: false }]) {
    const h = setup(settings); await flush(); assert.equal(h.calls.length, 0);
    assert.equal(h.field('confidence').textContent, '—'); assert.equal(h.nodes.get('[data-detail-map]').hidden, true);
  }
});
test('a nondefault robot is selected before requesting its alert and late responses cannot survive switching', async () => {
  const h = setup({ snapshot: { robots: [{ id: OTHER }, { id: ROBOT }], robot: { id: OTHER }, hasLoaded: true } });
  await flush(); assert.deepEqual(h.calls, [[ROBOT, ALERT]]);
  const pending = defer(); h.respond(() => pending.promise); h.nodes.get('[data-detail-refresh]').click();
  h.update({ robots: [{ id: OTHER }, { id: ROBOT }], robot: { id: OTHER }, hasLoaded: true });
  pending.resolve(result()); await flush();
  assert.equal(h.field('confidence').textContent, '—'); assert.match(h.nodes.get('[data-detail-message]').textContent, /no longer selected/);
  h.respond(async () => result()); h.update({ robots: [{ id: ROBOT }], robot: { id: ROBOT }, hasLoaded: true }); await flush();
  assert.equal(h.field('confidence').textContent, '0.0%');
});
test('missing alerts, failed refreshes and revoked sessions clear previous details; retry recovers ordinary errors', async () => {
  const h = setup(); await flush();
  for (const status of [404, undefined]) {
    h.respond(async () => { throw Object.assign(Error('failed'), { status }); });
    h.nodes.get('[data-detail-refresh]').click(); await flush();
    assert.equal(h.field('object').textContent, '—'); assert.equal(h.nodes.get('[data-detail-meter]').attributes.role, undefined);
    assert.equal(h.nodes.get('[data-detail-map]').hidden, true); assert.equal(h.nodes.get('[data-detail-refresh]').disabled, false);
  }
  h.respond(async () => result()); h.nodes.get('[data-detail-refresh]').click(); await flush();
  assert.equal(h.field('object').textContent, result().alert.detection.objectType);
  h.respond(async () => null); h.nodes.get('[data-detail-refresh]').click(); await flush();
  assert.equal(h.field('object').textContent, '—'); assert.equal(h.nodes.get('[data-detail-refresh]').disabled, true);
  const count = h.calls.length; h.nodes.get('[data-detail-refresh]').click(); await flush(); assert.equal(h.calls.length, count);
});
test('page lifecycle discards pending results and reloads saved details when restored', async () => {
  const h = setup(); await flush(); const pending = defer(); h.respond(() => pending.promise);
  h.nodes.get('[data-detail-refresh]').click(); h.events.pagehide(); pending.resolve(result()); await flush();
  assert.equal(h.field('object').textContent, '—');
  h.respond(async () => result()); h.events.pageshow({ persisted: true }); await flush();
  assert.equal(h.field('object').textContent, result().alert.detection.objectType);
});
test('detail API sends credentials, validates matching identities and rejects missing or inconsistent data', async () => {
  let body = result(); const calls = [];
  const window = { location: { hostname: 'localhost' }, AbortController, setTimeout, clearTimeout,
    fetch: async (url, options) => { calls.push({ url, options }); return { ok: true, status: 200, json: async () => body }; } };
  const context = vm.createContext({ window, URLSearchParams }); vm.runInContext(read('assets/js/api/robot-api.js'), context);
  const api = window.aegironRobotApi; await api.getRobotAlert(ROBOT, ALERT);
  assert.equal(calls[0].options.credentials, 'include'); assert.equal(calls[0].options.cache, 'no-store');
  assert.match(calls[0].url, new RegExp(`/robots/${ROBOT}/alerts/${ALERT}$`));
  for (const mutate of [(x) => { x.robot.id = OTHER; }, (x) => { x.alert.id = OTHER; }, (x) => { x.alert.detection.gps.longitude = null; },
    (x) => { delete x.alert.media; }, (x) => { x.alert.tags = null; }, (x) => { x.alert.detection.confidence = 89; },
    (x) => { x.alert.latestReview = {}; }, (x) => { x.alert.media = {}; }]) {
    body = result(); mutate(body);
    await assert.rejects(api.getRobotAlert(ROBOT, ALERT), { code: 'INVALID_ALERT_DETAIL_RESPONSE' });
  }
});
test('details template is neutral, loads dependencies first and contains no demo facts or actionable fake review controls', () => {
  const html = read('detection-details.html');
  assert.ok(html.indexOf('components/alert-widgets.js') < html.indexOf('pages/detection-details.js'));
  assert.doesNotMatch(html, /2025-05-20|89%|Suspect seen|Person-Detection|1080p|30 FPS|data-review-action=/);
  assert.match(read('assets/js/components/alert-widgets.js'), /detection-details\.html\?robotId=/);
  assert.doesNotMatch(read('assets/js/pages/alerts.js'), /details\.disabled = true/);
});
function openReview(body, reviewerId = USER) {
  body.alert.status = 'under-review';
  body.alert.latestReview = { id: REVIEW, alertId: ALERT, reviewerId, reviewer: 'Reviewer one', notes: null, decision: null,
    startedAt: '2026-09-20T10:01:00Z', completedAt: null };
  return body;
}
function writeResult(body, wasCreated) {
  return { alert: { id: ALERT, status: body.alert.status }, review: { ...body.alert.latestReview },
    ...(wasCreated === undefined ? {} : { wasCreated }) };
}
test('an administrator starts one review, preserves a draft across refresh, saves notes and completes only after confirmation', async () => {
  const h = setup({ user: { id: USER, role: 'ADMIN' } }); let body = result();
  h.respond(async () => structuredClone(body)); await flush();
  assert.equal(h.node('review-start').hidden, false); assert.equal(h.node('review-editor').hidden, true);
  const pending = defer(); h.respondWrite(() => pending.promise);
  h.node('review-start').click(); h.node('review-start').click();
  assert.equal(h.writes.length, 1); assert.equal(h.field('status').textContent, 'Pending');
  assert.equal(h.node('detail-refresh').disabled, true);
  openReview(body); pending.resolve(writeResult(body, false)); await flush();
  assert.equal(h.node('review-start').hidden, true); assert.equal(h.node('review-editor').hidden, false);
  assert.equal(h.field('status').textContent, 'Under review'); assert.equal(h.badgeRefreshes, 1);
  h.type('Checked camera\n<script>plain notes</script>');
  h.update({ robots: [{ id: ROBOT }], robot: { id: ROBOT }, hasLoaded: true });
  h.node('detail-refresh').click(); await flush();
  assert.equal(h.node('review-input').value, 'Checked camera\n<script>plain notes</script>');
  h.respondWrite(async (method, args) => {
    assert.equal(method, 'update'); assert.deepEqual(args.slice(0, 3), [ROBOT, ALERT, REVIEW]);
    body.alert.latestReview.notes = args[3] || null;
    if (args[4]) { body.alert.status = args[4]; body.alert.latestReview.decision = args[4]; body.alert.latestReview.completedAt = '2026-09-20T10:03:00Z'; }
    return writeResult(body);
  });
  h.node('review-save').click(); await flush();
  assert.equal(h.field('review-notes').textContent, 'Checked camera\n<script>plain notes</script>');
  assert.match(h.node('review-notice').textContent, /notes saved/);
  const finish = defer(); h.respondWrite(() => finish.promise);
  h.node('review-verify').click(); h.node('review-false').click();
  assert.equal(h.writes.length, 3); assert.equal(h.field('status').textContent, 'Under review');
  assert.equal(h.node('review-input').disabled, true);
  body.alert.status = 'verified'; body.alert.latestReview.decision = 'verified'; body.alert.latestReview.completedAt = '2026-09-20T10:03:00Z';
  finish.resolve(writeResult(body)); await flush();
  assert.equal(h.field('status').textContent, 'Verified'); assert.equal(h.node('review-editor').hidden, true);
  assert.match(h.node('review-status').textContent, /cannot be changed/); assert.equal(h.badgeRefreshes, 3);
  h.node('review-verify').click(); h.node('review-start').click(); assert.equal(h.writes.length, 3);
});
test('viewers, operators, a different review owner and completed records never submit review changes', async () => {
  for (const role of ['viewer', 'operator']) {
    const h = setup({ user: { id: USER, role } }); await flush();
    assert.equal(h.node('review-start').hidden, true); assert.match(h.node('review-status').textContent, /Read-only/);
    h.node('review-start').click(); h.node('review-save').click(); h.node('review-verify').click(); await flush();
    assert.equal(h.writes.length, 0);
  }
  const h = setup({ user: { id: USER, role: 'root' } });
  h.respond(async () => openReview(result(), OTHER)); await flush();
  assert.equal(h.node('review-editor').hidden, true); assert.match(h.node('review-status').textContent, /Only that reviewer/);
  h.node('review-save').click(); h.node('review-false').click(); assert.equal(h.writes.length, 0);
});
test('failed saves retain the draft, conflicts reload canonical ownership and lost final replies recover through refresh', async () => {
  const h = setup({ user: { id: USER, role: 'admin' } }); let body = openReview(result());
  h.respond(async () => structuredClone(body)); await flush(); h.type('Keep this draft');
  h.respondWrite(async () => { throw Error('Connection lost'); }); h.node('review-save').click(); await flush();
  assert.equal(h.node('review-input').value, 'Keep this draft'); assert.equal(h.field('status').textContent, 'Under review');
  assert.match(h.node('review-notice').textContent, /could not be confirmed/);
  h.respondWrite(async () => { body.alert.status = 'false-positive'; body.alert.latestReview.decision = 'false-positive';
    body.alert.latestReview.completedAt = '2026-09-20T10:03:00Z'; body.alert.latestReview.notes = 'Keep this draft'; throw Error('Reply lost'); });
  h.node('review-false').click(); await flush(); assert.equal(h.field('status').textContent, 'Under review');
  h.node('detail-refresh').click(); await flush(); assert.equal(h.field('status').textContent, 'False positive');
  assert.equal(h.node('review-editor').hidden, false); assert.equal(h.node('review-input').readOnly, true);
  body = openReview(result()); h.node('detail-refresh').click(); await flush(); h.type('Local edit');
  h.respondWrite(async () => { body = openReview(result(), OTHER); throw Object.assign(Error('Conflict'), { status: 409 }); });
  h.node('review-save').click(); await flush();
  assert.equal(h.node('review-editor').hidden, false); assert.equal(h.node('review-input').readOnly, true);
  assert.match(h.node('review-notice').textContent, /Latest saved details loaded/);
  h.node('review-verify').click(); assert.equal(h.writes.length, 3);
});
test('notes enforce 500 characters, blank notes clear canonically, and restored pages preserve drafts with a changed-note notice', async () => {
  const h = setup({ user: { id: USER, role: 'admin' } }); const body = openReview(result());
  h.respond(async () => structuredClone(body)); await flush();
  h.type('x'.repeat(501)); h.node('review-save').click(); assert.equal(h.writes.length, 0);
  assert.equal(h.node('review-save').disabled, true); assert.equal(h.node('review-count').textContent, '501 / 500');
  h.type('A draft'); h.events.pagehide(); h.events.pageshow({ persisted: true }); await flush();
  assert.equal(h.node('review-input').value, 'A draft');
  h.events.pagehide(); body.alert.latestReview.notes = 'Saved elsewhere'; h.events.pageshow({ persisted: true }); await flush();
  assert.equal(h.node('review-input').value, 'A draft'); assert.match(h.node('review-notice').textContent, /saved review changed/);
  h.type(''); h.respondWrite(async (_, args) => { assert.equal(args[3], ''); body.alert.latestReview.notes = null; return writeResult(body); });
  h.node('review-save').click(); await flush(); assert.equal(h.node('review-input').value, '');
  assert.equal(h.field('review-notes').textContent, 'No notes recorded');
});
test('a pending save cannot revive data after switching robots or hiding the page, and access loss clears notes', async () => {
  for (const hide of [false, true]) {
    const h = setup({ user: { id: USER, role: 'admin' } }); const body = openReview(result());
    h.respond(async () => structuredClone(body)); await flush(); h.type('Sensitive draft');
    const pending = defer(); h.respondWrite(() => pending.promise); h.node('review-verify').click();
    if (hide) h.events.pagehide(); else h.update({ robot: { id: OTHER }, robots: [{ id: ROBOT }, { id: OTHER }], hasLoaded: true });
    body.alert.status = 'verified'; body.alert.latestReview.decision = 'verified'; body.alert.latestReview.completedAt = '2026-09-20T10:03:00Z';
    pending.resolve(writeResult(body)); await flush();
    assert.equal(h.field('status').textContent, '—'); assert.equal(h.node('review-editor').hidden, true); assert.equal(h.badgeRefreshes, 0);
  }
  const h = setup({ user: { id: USER, role: 'admin' } }); h.respond(async () => openReview(result())); await flush(); h.type('Sensitive draft');
  h.respondWrite(async () => null); h.node('review-save').click(); await flush();
  assert.equal(h.node('review-input').value, ''); assert.equal(h.field('review-notes').textContent, '—');
  assert.equal(h.node('detail-refresh').disabled, true);
});
test('review API uses authenticated JSON writes, matches returned IDs and refuses unconfirmed notes, decisions or malformed states', async () => {
  let body = writeResult(openReview(result()), true); const calls = [];
  const window = { location: { hostname: 'localhost' }, AbortController, setTimeout, clearTimeout,
    fetch: async (url, options) => { calls.push({ url, options }); return { ok: true, status: 200, json: async () => body }; } };
  const context = vm.createContext({ window, URLSearchParams }); vm.runInContext(read('assets/js/api/robot-api.js'), context);
  const api = window.aegironRobotApi; await api.startRobotAlertReview(ROBOT, ALERT);
  assert.equal(calls[0].options.method, 'POST'); assert.equal(calls[0].options.body, '{}');
  assert.equal(calls[0].options.credentials, 'include'); assert.equal(calls[0].options.cache, 'no-store');
  assert.equal(calls[0].options.headers['Content-Type'], 'application/json');
  for (const mutate of [(x) => { x.review.id = null; }, (x) => { x.review.alertId = OTHER; },
    (x) => { x.review.reviewerId = ''; }, (x) => { x.alert.status = 'pending'; }, (x) => { x.review.completedAt = '2026-09-20T10:03:00Z'; },
    (x) => { delete x.wasCreated; }]) {
    body = writeResult(openReview(result()), true); mutate(body);
    await assert.rejects(api.startRobotAlertReview(ROBOT, ALERT), { code: 'INVALID_ALERT_REVIEW_RESPONSE' });
  }
  body = writeResult(openReview(result())); body.review.notes = 'Saved text';
  await api.updateRobotAlertReview(ROBOT, ALERT, REVIEW, 'Saved text');
  assert.equal(calls.at(-1).options.method, 'PATCH'); assert.equal(calls.at(-1).options.body, '{"notes":"Saved text"}');
  for (const mutate of [(x) => { x.review.id = OTHER; }, (x) => { x.review.notes = 'Different text'; },
    (x) => { x.review.decision = 'verified'; x.alert.status = 'verified'; x.review.completedAt = '2026-09-20T10:03:00Z'; }]) {
    body = writeResult(openReview(result())); body.review.notes = 'Saved text'; mutate(body);
    await assert.rejects(api.updateRobotAlertReview(ROBOT, ALERT, REVIEW, 'Saved text'), { code: 'INVALID_ALERT_REVIEW_RESPONSE' });
  }
  const count = calls.length;
  await assert.rejects(api.updateRobotAlertReview(ROBOT, ALERT, REVIEW, 'x'.repeat(501)));
  await assert.rejects(api.updateRobotAlertReview(ROBOT, ALERT, REVIEW, '', 'pending')); assert.equal(calls.length, count);
  body = writeResult(openReview(result())); body.review.notes = null;
  await api.updateRobotAlertReview(ROBOT, ALERT, REVIEW, '');
});
test('restoring a cached page waits for the fresh access check and removes old-user controls and drafts', async () => {
  const h = setup({ user: { id: USER, role: 'admin' } }); const body = openReview(result());
  h.respond(async () => structuredClone(body)); await flush(); h.type('Private old-user draft'); h.events.pagehide();
  const access = defer(); h.window.AegironPageAccess.ready = access.promise;
  const count = h.calls.length; h.events.pageshow({ persisted: true }); await flush();
  assert.equal(h.calls.length, count); assert.equal(h.node('review-editor').hidden, true);
  access.resolve({ allowed: true, user: { id: OTHER, role: 'viewer' } }); await flush();
  assert.equal(h.node('review-input').value, ''); assert.equal(h.node('review-editor').hidden, true);
  assert.match(h.node('review-status').textContent, /Read-only/); h.node('review-save').click(); assert.equal(h.writes.length, 0);
  h.events.pagehide(); h.window.AegironPageAccess.ready = Promise.resolve({ allowed: false, user: null });
  h.events.pageshow({ persisted: true }); await flush(); assert.equal(h.field('review-info').textContent, '—');
});
test('a write response for a different session user cannot confirm a decision or change local saved notes', async () => {
  const h = setup({ user: { id: USER, role: 'admin' } }); const body = openReview(result());
  h.respond(async () => structuredClone(body)); await flush(); h.type('My draft');
  h.respondWrite(async () => { const reply = writeResult(body); reply.review.reviewerId = OTHER; reply.review.notes = 'My draft'; return reply; });
  h.node('review-save').click(); await flush();
  assert.equal(h.field('review-notes').textContent, 'No notes recorded'); assert.equal(h.node('review-input').value, 'My draft');
  assert.match(h.node('review-notice').textContent, /could not be confirmed/); assert.equal(h.badgeRefreshes, 0);
});
test('a revoked detail session stays blocked until fresh allowed access restores the cached page', async () => {
  const h = setup({ user: { id: USER, role: 'admin' } }); await flush();
  h.respond(async () => { throw Object.assign(Error('Access revoked'), { status: 403 }); });
  h.node('detail-refresh').click(); await flush(); assert.equal(h.node('detail-refresh').disabled, true);
  const count = h.calls.length; h.respond(async () => result()); h.node('detail-refresh').click(); await flush();
  assert.equal(h.calls.length, count);
  h.events.pagehide(); h.window.AegironPageAccess.ready = Promise.resolve({ allowed: true, user: { id: USER, role: 'admin' } });
  h.events.pageshow({ persisted: true }); await flush();
  assert.equal(h.calls.length, count + 1); assert.equal(h.node('detail-refresh').disabled, false);
  assert.equal(h.node('review-start').hidden, false); assert.equal(h.field('status').textContent, 'Pending');
});

function withSnapshot(body = result(), box = { x: 0.25, y: 0.1, width: 0.5, height: 0.75 }) {
  body.alert.media = { id: MEDIA, mimeType: 'image/png', byteSize: 4, widthPx: 800, heightPx: 400,
    capturedAt: '2026-09-20T10:00:00Z', previewAvailable: true };
  body.alert.detection.boundingBox = box;
  return body;
}
function decode(h, width = 800, height = 400) {
  const image = h.node('snapshot-image'); image.naturalWidth = width; image.naturalHeight = height; image.onload?.();
}
test('saved image bounds use the decoded image aspect, safe text and normalized percentages; missing bounds draw no box', async () => {
  const h = setup(); h.respond(async () => withSnapshot()); await flush();
  assert.equal(h.snapshots.length, 1); assert.deepEqual(h.snapshots[0].slice(0, 2), [ROBOT, ALERT]);
  assert.equal(h.node('snapshot-frame').hidden, true); assert.equal(h.node('snapshot-box').hidden, true);
  decode(h);
  assert.equal(h.node('snapshot-frame').hidden, false); assert.equal(h.field('media-message').hidden, true);
  assert.equal(h.node('snapshot-frame').attributes['aspect-ratio'], '800 / 400');
  assert.equal(h.node('snapshot-box').hidden, false);
  assert.equal(h.node('snapshot-box').attributes.left, '25%'); assert.equal(h.node('snapshot-box').attributes.top, '10%');
  assert.equal(h.node('snapshot-box').attributes.width, '50%'); assert.equal(h.node('snapshot-box').attributes.height, '75%');
  assert.equal(h.node('snapshot-label').textContent, '<img src=x onerror=bad()> · 0.0%');
  assert.match(h.node('snapshot-image').alt, /Saved detection snapshot/);
  assert.match(h.node('snapshot-box').attributes['aria-label'], /Recorded object bounds/);
  const css = read('assets/css/pages/detection-details.css');
  assert.match(css, /\.detection-snapshot-frame\s*\{[^}]*position: relative;[^}]*width: 100%/);
  assert.match(css, /\.detection-snapshot-image\s*\{[^}]*width: 100%; height: auto/);
  assert.doesNotMatch(css, /\.detection-snapshot-image\s*\{[^}]*object-fit: cover/);
  h.respond(async () => withSnapshot(result(), null)); h.node('detail-refresh').click(); await flush(); decode(h);
  assert.deepEqual(h.revoked, ['blob:test-0']); assert.equal(h.node('snapshot-box').hidden, true);
  assert.match(h.node('snapshot-caption').textContent, /No object bounds/);
});
test('decoded size mismatch, corrupt images and request failures hide only the preview and preserve review actions', async () => {
  const h = setup({ user: { id: USER, role: 'admin' } }); h.respond(async () => withSnapshot()); await flush();
  decode(h, 400, 800);
  assert.equal(h.node('snapshot-frame').hidden, true); assert.equal(h.node('snapshot-image').src, undefined);
  assert.deepEqual(h.revoked, ['blob:test-0']); assert.match(h.field('media-message').textContent, /could not be loaded/);
  assert.equal(h.field('status').textContent, 'Pending'); assert.equal(h.node('review-start').hidden, false);
  h.node('detail-refresh').click(); await flush(); h.node('snapshot-image').onerror();
  assert.deepEqual(h.revoked, ['blob:test-0', 'blob:test-1']); assert.equal(h.node('snapshot-box').hidden, true);
  h.respondSnapshot(async () => { throw Error('Network error'); }); h.node('detail-refresh').click(); await flush();
  assert.equal(h.node('detail-refresh').disabled, false); assert.equal(h.node('review-start').disabled, false);
  assert.match(h.field('media-message').textContent, /Refresh details/);
  h.respondSnapshot(async () => new Blob(['test'], { type: 'image/png' })); h.node('detail-refresh').click(); await flush(); decode(h);
  assert.equal(h.node('snapshot-frame').hidden, false);
});
test('refresh, pagehide, switching robots and late image callbacks cannot retain or revive a previous preview', async () => {
  const h = setup(); h.respond(async () => withSnapshot()); await flush();
  const oldLoad = h.node('snapshot-image').onload; decode(h);
  const pending = defer(); h.respondSnapshot(() => pending.promise);
  h.node('detail-refresh').click(); await flush();
  assert.equal(h.node('snapshot-frame').hidden, true); assert.deepEqual(h.revoked, ['blob:test-0']);
  oldLoad(); assert.equal(h.node('snapshot-frame').hidden, true);
  h.events.pagehide(); pending.resolve(new Blob(['test'], { type: 'image/png' })); await flush();
  assert.equal(h.urls.length, 1); assert.equal(h.node('snapshot-image').src, undefined);
  h.respondSnapshot(async () => new Blob(['test'], { type: 'image/png' })); h.events.pageshow({ persisted: true }); await flush();
  const lateDecode = h.node('snapshot-image').onload;
  h.update({ robots: [{ id: ROBOT }, { id: OTHER }], robot: { id: OTHER }, hasLoaded: true });
  lateDecode(); assert.equal(h.node('snapshot-frame').hidden, true);
  assert.deepEqual(h.revoked, ['blob:test-0', 'blob:test-1']);
});
test('a snapshot authentication failure clears saved details and drafts, while a stale failure cannot affect a newer alert load', async () => {
  const h = setup({ user: { id: USER, role: 'admin' } }); h.respond(async () => withSnapshot(openReview(result()))); await flush();
  decode(h); h.type('Private draft'); h.respondSnapshot(async () => null); h.node('detail-refresh').click(); await flush();
  assert.equal(h.field('object').textContent, '—'); assert.equal(h.node('review-input').value, '');
  assert.equal(h.node('detail-refresh').disabled, true); assert.equal(h.node('snapshot-frame').hidden, true);
  assert.deepEqual(h.revoked, ['blob:test-0']);
  const g = setup(); const pending = defer(); g.respond(async () => withSnapshot()); g.respondSnapshot(() => pending.promise); await flush();
  g.respondSnapshot(async () => new Blob(['test'], { type: 'image/png' })); g.node('detail-refresh').click(); await flush(); decode(g);
  pending.resolve(null); await flush();
  assert.equal(g.node('snapshot-frame').hidden, false); assert.equal(g.field('status').textContent, 'Pending');
});
test('review saves reuse the current snapshot and never duplicate a binary fetch or discard its image', async () => {
  const h = setup({ user: { id: USER, role: 'admin' } }); const body = withSnapshot(openReview(result()));
  h.respond(async () => structuredClone(body)); await flush(); decode(h); h.type('Notes');
  h.respondWrite(async (_, args) => { body.alert.latestReview.notes = args[3]; return writeResult(body); });
  h.node('review-save').click(); await flush();
  assert.equal(h.snapshots.length, 1); assert.equal(h.revoked.length, 0); assert.equal(h.node('snapshot-frame').hidden, false);
  assert.equal(h.field('review-notes').textContent, 'Notes');
});
test('details reject absent or invalid bounds and available media without a supported type, dimensions or preview flag', async () => {
  let body = withSnapshot();
  const window = { location: { hostname: 'localhost' }, AbortController, setTimeout, clearTimeout,
    fetch: async () => ({ ok: true, status: 200, json: async () => body }) };
  const context = vm.createContext({ window, URLSearchParams }); vm.runInContext(read('assets/js/api/robot-api.js'), context);
  await window.aegironRobotApi.getRobotAlert(ROBOT, ALERT);
  for (const mutate of [(x) => { delete x.alert.detection.boundingBox; }, (x) => { x.alert.detection.boundingBox.width = 0; },
    (x) => { x.alert.detection.boundingBox.x = 0.9; }, (x) => { x.alert.detection.boundingBox.y = -1; },
    (x) => { x.alert.detection.boundingBox.units = 'pixels'; }, (x) => { x.alert.media = null; },
    (x) => { x.alert.detection.boundingBox.height = '0.2'; }, (x) => { x.alert.media.mimeType = 'image/svg+xml'; },
    (x) => { x.alert.media.byteSize = 2 * 1024 * 1024 + 1; }, (x) => { x.alert.media.widthPx = null; },
    (x) => { x.alert.media.widthPx = 4097; }, (x) => { x.alert.media.heightPx = 4097; },
    (x) => { delete x.alert.media.previewAvailable; }, (x) => { x.alert.media.id = 'arbitrary'; }]) {
    body = withSnapshot(); mutate(body);
    await assert.rejects(window.aegironRobotApi.getRobotAlert(ROBOT, ALERT), { code: 'INVALID_ALERT_DETAIL_RESPONSE' });
  }
  body = withSnapshot(); body.alert.media.widthPx = 4096; body.alert.media.heightPx = 4096;
  await window.aegironRobotApi.getRobotAlert(ROBOT, ALERT);
  body = withSnapshot(); body.alert.media.previewAvailable = false; body.alert.media.mimeType = 'application/octet-stream';
  body.alert.media.widthPx = null; body.alert.media.heightPx = null;
  await window.aegironRobotApi.getRobotAlert(ROBOT, ALERT);
});
function binaryApi() {
  let responder, timeoutCallback; const calls = []; let cleared = 0;
  const window = { location: { hostname: 'localhost' }, AbortController, Blob,
    setTimeout(fn, ms) { assert.equal(ms, 8000); timeoutCallback = fn; return 1; }, clearTimeout() { cleared++; },
    fetch: async (url, options) => { calls.push({ url, options }); return responder(options); } };
  const context = vm.createContext({ window, URLSearchParams }); vm.runInContext(read('assets/js/api/robot-api.js'), context);
  return { window, api: window.aegironRobotApi, calls, get cleared() { return cleared; },
    respond(fn) { responder = fn; }, timeout() { timeoutCallback(); } };
}
function binaryResponse({ mime = 'image/png', length = '4', blob = new Blob(['test'], { type: 'image/png' }) } = {}) {
  return { ok: true, status: 200, headers: { get: (key) => key === 'Content-Type' ? mime : key === 'Content-Length' ? length : null }, blob: async () => blob };
}
test('snapshot API uses the authenticated scoped endpoint and accepts only matching JPEG or PNG bytes', async () => {
  const h = binaryApi(), media = withSnapshot().alert.media; h.respond(async () => binaryResponse());
  const blob = await h.api.getRobotAlertSnapshot(ROBOT, ALERT, media);
  assert.equal(blob.type, 'image/png'); assert.equal(blob.size, 4); assert.equal(h.cleared, 1);
  assert.match(h.calls[0].url, new RegExp(`/robots/${ROBOT}/alerts/${ALERT}/snapshot\\?mediaId=${MEDIA}$`));
  assert.equal(h.calls[0].options.credentials, 'include'); assert.equal(h.calls[0].options.cache, 'no-store');
  assert.equal(h.calls[0].options.method, 'GET');
  const mismatches = [binaryResponse({ mime: 'image/jpeg' }), binaryResponse({ mime: 'text/html' }), binaryResponse({ length: '8' }),
    binaryResponse({ blob: new Blob(['bad!'], { type: 'image/svg+xml' }) }), binaryResponse({ length: null, blob: new Blob(['longer'], { type: 'image/png' }) })];
  for (const response of mismatches) {
    h.respond(async () => response);
    await assert.rejects(h.api.getRobotAlertSnapshot(ROBOT, ALERT, media), { code: 'INVALID_ALERT_SNAPSHOT_RESPONSE' });
  }
  const count = h.calls.length;
  for (const invalid of [{ ...media, previewAvailable: false }, { ...media, byteSize: 0 }, { ...media, byteSize: 2 * 1024 * 1024 + 1 },
    { ...media, widthPx: 4097 }, { ...media, heightPx: 4097 },
    { ...media, id: 'https://untrusted.invalid/image' }]) {
    await assert.rejects(h.api.getRobotAlertSnapshot(ROBOT, ALERT, invalid), { code: 'INVALID_ALERT_SNAPSHOT_RESPONSE' });
  }
  assert.equal(h.calls.length, count);
  h.respond(async () => binaryResponse({ mime: 'image/jpeg', blob: new Blob(['test'], { type: 'image/jpeg' }) }));
  assert.equal((await h.api.getRobotAlertSnapshot(ROBOT, ALERT, { ...media, mimeType: 'image/jpeg' })).type, 'image/jpeg');
});
test('snapshot requests keep the timeout through body reading, redirect expired sessions and retain HTTP errors', async () => {
  const h = binaryApi(), media = withSnapshot().alert.media;
  h.respond(async (options) => ({ ...binaryResponse(), blob: () => new Promise((_, reject) => options.signal.addEventListener('abort',
    () => reject(Object.assign(Error('Aborted'), { name: 'AbortError' })))) }));
  const pending = h.api.getRobotAlertSnapshot(ROBOT, ALERT, media); await flush();
  assert.equal(h.cleared, 0); h.timeout(); await assert.rejects(pending, { name: 'TimeoutError', code: 'REQUEST_TIMEOUT' });
  assert.equal(h.cleared, 1);
  h.respond(async () => ({ ok: false, status: 401 })); assert.equal(await h.api.getRobotAlertSnapshot(ROBOT, ALERT, media), null);
  assert.equal(h.window.location.href, 'index.html');
  h.respond(async () => ({ ok: false, status: 404, json: async () => ({ error: { message: 'Snapshot missing' } }) }));
  await assert.rejects(h.api.getRobotAlertSnapshot(ROBOT, ALERT, media), { status: 404, message: 'Snapshot missing' });
});
test('streamed snapshot bytes are bounded before allocation and the reader is cancelled when metadata size is exceeded', async () => {
  const h = binaryApi(), media = withSnapshot().alert.media; let cancelled = false;
  const stream = new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array([1, 2, 3, 4, 5])); }, cancel() { cancelled = true; } });
  h.respond(async () => ({ ...binaryResponse({ length: null }), body: stream }));
  await assert.rejects(h.api.getRobotAlertSnapshot(ROBOT, ALERT, media), { code: 'INVALID_ALERT_SNAPSHOT_RESPONSE' });
  assert.equal(cancelled, true); assert.equal(stream.locked, false);
});
test('snapshot caller cancellation aborts body reading separately from timeout and detaches the external listener', async () => {
  const h = binaryApi(), media = withSnapshot().alert.media, controller = new AbortController();
  let added = 0, removed = 0;
  const signal = { get aborted() { return controller.signal.aborted; },
    addEventListener(...args) { added++; controller.signal.addEventListener(...args); },
    removeEventListener(...args) { removed++; controller.signal.removeEventListener(...args); } };
  h.respond(async (options) => ({ ...binaryResponse(), blob: () => new Promise((_, reject) => options.signal.addEventListener('abort',
    () => reject(Object.assign(Error('Aborted'), { name: 'AbortError' })))) }));
  const pending = h.api.getRobotAlertSnapshot(ROBOT, ALERT, media, { signal }); await flush();
  controller.abort(); h.timeout();
  await assert.rejects(pending, { name: 'AbortError', code: 'REQUEST_ABORTED' });
  assert.equal(added, 1); assert.equal(removed, 1); assert.equal(h.cleared, 1);
  assert.equal(h.calls[0].options.signal.aborted, true);
  const count = h.calls.length;
  await assert.rejects(h.api.getRobotAlertSnapshot(ROBOT, ALERT, media, { signal }), { name: 'AbortError', code: 'REQUEST_ABORTED' });
  assert.equal(h.calls.length, count); assert.equal(removed, 2);
  const late = defer(), next = new AbortController(); h.respond(() => late.promise);
  const delayed = h.api.getRobotAlertSnapshot(ROBOT, ALERT, media, { signal: next.signal });
  next.abort(); late.resolve(binaryResponse());
  await assert.rejects(delayed, { name: 'AbortError', code: 'REQUEST_ABORTED' });
});
test('clearing a snapshot actually aborts its pending request on refresh, pagehide and robot change', async () => {
  for (const action of ['refresh', 'pagehide', 'robot']) {
    const h = setup(), pending = defer(); h.respond(async () => withSnapshot()); h.respondSnapshot(() => pending.promise); await flush();
    const signal = h.snapshots[0][3].signal; assert.equal(signal.aborted, false);
    h.respondSnapshot(async () => new Blob(['test'], { type: 'image/png' }));
    if (action === 'refresh') h.node('detail-refresh').click();
    else if (action === 'pagehide') h.events.pagehide();
    else h.update({ robots: [{ id: ROBOT }, { id: OTHER }], robot: { id: OTHER }, hasLoaded: true });
    assert.equal(signal.aborted, true);
    pending.resolve(new Blob(['test'], { type: 'image/png' })); await flush();
    assert.equal(h.urls.length, action === 'refresh' ? 1 : 0);
    assert.equal(h.node('snapshot-frame').hidden, true);
  }
});
