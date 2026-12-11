const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const source = readFileSync(join(__dirname, '../assets/js/components/camera-stream.js'), 'utf8');
const contentType = 'multipart/x-mixed-replace; boundary="frame"';
const jpeg = Buffer.from([255, 216, 1, 2, 255, 217]);
function part(withLength = true) {
  return Buffer.concat([Buffer.from('--frame\r\nContent-Type: image/jpeg\r\n'
    + (withLength ? `Content-Length: ${jpeg.length}\r\n` : '') + '\r\n'), jpeg, Buffer.from('\r\n')]);
}
function element() {
  return { dataset: {}, hidden: true, textContent: '', handlers: {},
    removeAttribute(name) { delete this[name]; },
    addEventListener(name, fn) { this.handlers[name] = fn; } };
}
function setup() {
  const nodes = new Map();
  for (const key of ['[data-camera-stream]', '.camera-feed-stage', '.camera-feed-empty',
    '.camera-live-label', '[data-camera-meta="resolution"]', '[data-camera-meta="frame-rate"]',
    '[data-camera-frame-time]', '[data-camera-capture]']) nodes.set(key, element());
  const statusUpdates = [];
  const status = element();
  Object.defineProperty(status, 'textContent', {
    get: () => statusUpdates.at(-1) || '',
    set: (text) => statusUpdates.push(text),
  });
  nodes.set('[data-camera-stream-status]', status);
  const panel = { dataset: {}, querySelector: (key) => nodes.get(key) };
  const toggle = element(), toggleLabel = element();
  const requests = [], timers = new Map(), revoked = [], probes = [];
  let timerId = 0, blobId = 0;
  const window = {
    AbortController, location: {}, handlers: {},
    aegironRobotApi: { getCameraStreamUrl: (robot, camera) => `/stream/${robot}/${camera}` },
    fetch(url, options) { return new Promise((resolve, reject) => {
      requests.push({ url, options, resolve, reject });
      options.signal.addEventListener('abort', () => reject(Error('Aborted')));
    }); },
    setTimeout(fn, ms) { const id = ++timerId; timers.set(id, { fn, ms }); return id; },
    clearTimeout(id) { timers.delete(id); },
    addEventListener(name, fn) { this.handlers[name] = fn; },
    Image: class { constructor() { this.naturalWidth = 320; this.naturalHeight = 240; probes.push(this); } },
  };
  vm.runInNewContext(source, { window, document: { querySelector: (key) =>
    key === '[data-stream-toggle]' ? toggle : toggleLabel },
    TextEncoder, TextDecoder, Uint8Array, Blob, URL: {
      createObjectURL: () => `blob:${++blobId}`, revokeObjectURL: (url) => revoked.push(url),
    }, Date });
  return { window, nodes, panel, toggle, requests, timers, revoked, probes, statusUpdates,
    player: window.aegironCameraStream.create(panel),
    parser: window.aegironCameraStream.createParser,
    fire(ms) { const entry = [...timers].find(([, t]) => t.ms === ms);
      assert.ok(entry, `Expected timer ${ms}`); timers.delete(entry[0]); entry[1].fn(); },
    cleanup() { window.handlers.pagehide(); },
  };
}
const flush = () => new Promise((resolve) => setImmediate(resolve));
function respondWithStream(request) {
  let stream;
  const body = new ReadableStream({ start(controller) { stream = controller;
    request.options.signal.addEventListener('abort', () => { try { controller.error(Error('Aborted')); } catch {} });
  } });
  request.resolve({ ok: true, headers: new Headers({ 'content-type': contentType }), body });
  return stream;
}

test('MJPEG parser handles byte fragmentation, optional lengths and joining mid-frame', () => {
  const { parser } = setup();
  const bytes = Buffer.concat([Buffer.from('previous partial JPEG\r\n'), part(), part(false), Buffer.from('--frame--\r\n')]);
  const decoder = parser(contentType), frames = [];
  for (const byte of bytes) frames.push(...decoder.push(Uint8Array.of(byte)));
  assert.equal(frames.length, 2);
  for (const frame of frames) assert.deepEqual(Buffer.from(frame), jpeg);
});

test('MJPEG parser rejects unsupported streams, oversized frames and invalid image bytes', () => {
  const { parser } = setup();
  assert.throws(() => parser('text/html'));
  assert.throws(() => parser(contentType).push(Buffer.from('--frame\r\nContent-Type: image/jpeg\r\nContent-Length: 99999999\r\n\r\n')));
  assert.throws(() => parser(contentType).push(Buffer.from('--frame\r\nContent-Type: image/jpeg\r\nContent-Length: 4\r\n\r\nnope')));
  assert.throws(() => parser(contentType).push(new Uint8Array(4 * 1024 * 1024 + 8193)));
});

test('stream becomes live only after JPEG decoding and clears old images on a frame timeout', async () => {
  const h = setup(); h.player.select('robot', 'camera');
  assert.equal(h.requests[0].options.credentials, 'include');
  assert.equal(h.requests[0].options.cache, 'no-store');
  const stream = respondWithStream(h.requests[0]);
  await flush(); stream.enqueue(part()); await flush();
  assert.equal(h.panel.dataset.streamState, 'waiting');
  assert.equal(h.nodes.get('[data-camera-capture]').disabled, true);
  h.probes[0].onload(); await flush();
  assert.equal(h.panel.dataset.streamState, 'active');
  assert.equal(h.nodes.get('[data-camera-stream]').hidden, false);
  assert.equal(h.nodes.get('[data-camera-meta="resolution"]').textContent, '320 × 240');
  assert.equal(h.nodes.get('[data-camera-capture]').disabled, false);
  h.fire(12000); await flush();
  assert.equal(h.panel.dataset.streamState, 'unavailable');
  assert.equal(h.nodes.get('[data-camera-stream]').hidden, true);
  assert.equal(h.nodes.get('[data-camera-frame-time]').textContent, 'No frame received');
  assert.deepEqual(h.revoked, ['blob:1']);
  h.fire(1000); assert.equal(h.requests.length, 2);
  h.cleanup(); await flush();
});

test('camera status announces live once and reports a later interruption', async () => {
  const h = setup();
  try {
    h.player.select('robot', 'camera');
    const stream = respondWithStream(h.requests[0]);
    await flush();
    for (let frame = 0; frame < 2; frame++) {
      stream.enqueue(part()); await flush();
      h.probes[frame].onload(); await flush();
    }
    assert.deepEqual(h.statusUpdates, ['No camera selected', 'Connecting to camera…', 'Camera stream is live.']);
    h.fire(12000); await flush();
    assert.equal(h.statusUpdates.at(-1), 'Camera disconnected. Reconnecting…');
  } finally {
    h.cleanup();
    await flush();
  }
});

test('camera switching discards old replies and manual stop survives metadata reload', async () => {
  const h = setup(); h.player.select('robot', 'one'); h.player.select('robot', 'two');
  assert.equal(h.requests[0].options.signal.aborted, true);
  assert.equal(h.requests[1].url, '/stream/robot/two');
  h.toggle.handlers.click();
  assert.equal(h.requests[1].options.signal.aborted, true);
  h.player.select('robot', null); h.player.select('robot', 'two');
  assert.equal(h.requests.length, 2);
  assert.equal(h.panel.dataset.streamState, 'stopped');
  h.toggle.handlers.click(); assert.equal(h.requests.length, 3);
  await flush(); assert.equal(h.panel.dataset.streamState, 'waiting');
  h.cleanup(); await flush();
});

test('missing configuration stops automatic retries but metadata reload can try again', async () => {
  const h = setup(); h.player.select('robot', 'camera');
  h.requests[0].resolve({ ok: false, status: 503, json: async () => ({ error: { code: 'CAMERA_STREAM_NOT_CONFIGURED' } }) });
  await flush();
  assert.equal(h.timers.size, 0);
  assert.equal(h.nodes.get('.camera-feed-empty').textContent, 'No stream configured for this camera');
  h.player.select('robot', null); h.player.select('robot', 'camera');
  assert.equal(h.requests.length, 2);
  h.cleanup(); await flush();
});

test('authentication failure stops playback, clears retry timers and redirects to login', async () => {
  const h = setup(); h.player.select('robot', 'camera');
  h.requests[0].resolve({ ok: false, status: 401, json: async () => ({}) }); await flush();
  assert.equal(h.window.location.href, 'index.html');
  assert.equal(h.timers.size, 0);
  assert.equal(h.panel.dataset.streamState, 'unavailable');
  h.cleanup();
});

test('both camera pages load the shared player before metadata wiring and hide unavailable settings', () => {
  for (const page of ['dashboard', 'live-monitoring']) {
    const html = readFileSync(join(__dirname, `../${page}.html`), 'utf8');
    assert.ok(html.indexOf('components/camera-stream.js') < html.indexOf('components/camera-feed.js'));
    assert.match(html, /<img[^>]*data-camera-stream[^>]*hidden/);
    assert.match(html, /data-camera-frame-time/);
    assert.match(html, /class="visually-hidden"\s+data-camera-stream-status\s+role="status"\s+aria-atomic="true"/);
    assert.match(html, /class="[^"]*camera-live-label[^"]*">NO LIVE FEED/);
    assert.doesNotMatch(html, />\s*LIVE\s*</);
    assert.doesNotMatch(html, /data-camera-meta="resolution">1080p/);
  }
});
