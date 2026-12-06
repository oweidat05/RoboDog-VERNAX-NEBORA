const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const root = join(__dirname, '..');
const source = readFileSync(join(root, 'assets/js/components/system-meta.js'), 'utf8');
const dataSource = readFileSync(join(root, 'assets/js/data/robot-data.js'), 'utf8');
const readingUtilsSource = readFileSync(
  join(root, "assets/js/shared/reading-utils.js"),
  "utf8",
);
function reading(quality, age = 0) {
  const date = new Date(Date.now() - age).toISOString();
  return { freshness: { staleAfterMs: 60000 }, telemetry: {
    communication: { qualityPercentage: quality }, fieldMetadata: { communication: {
      qualityPercentage: { observedAt: date, receivedAt: date, isStale: false },
    } },
  } };
}
async function flush() { for (let i = 0; i < 20; i++) await Promise.resolve(); }
function setup({ latest = async () => reading(92), allowed = true } = {}) {
  const nodes = Object.fromEntries(['code', 'label', 'icon'].map(key => [key, {
    textContent: '', dataset: {}, attributes: {}, setAttribute(k, v) { this.attributes[k] = v; },
  }]));
  const selectors = { '[data-system-robot-code]': nodes.code,
    '[data-system-connection-label]': nodes.label, '[data-system-connection-icon]': nodes.icon };
  const container = { querySelector: key => selectors[key] };
  const select = { value: '', matches: key => key === '[data-system-meta-source]' };
  const events = {}; const timers = new Map(); let requests = 0;
  const document = {
    querySelector: key => key === '[data-system-meta-source]' ? select : container,
    querySelectorAll: () => [container], addEventListener: (name, fn) => { events[name] = fn; },
  };
  const window = { AegironPageAccess: { ready: Promise.resolve({ allowed }) },
    setInterval: (fn, ms) => { timers.set(ms, fn); return ms; }, clearInterval: ms => timers.delete(ms),
    aegironRobotApi: {
      getRobots: async () => { requests++; return [{ id: 'a', code: 'Robot A' }, { id: 'b', code: 'Robot B' }]; },
      getLatestRobotTelemetry: latest,
    },
  };
 const context = vm.createContext({ window, document });

const api = window.aegironRobotApi;
vm.runInContext(readFileSync(join(root, 'assets/js/api/robot-api.js'), 'utf8'), context);
window.aegironRobotApi = { ...window.aegironRobotApi, ...api };

vm.runInContext(readingUtilsSource, context);
vm.runInContext(dataSource, context);
vm.runInContext(source, context);
  return { nodes, events, timers, select, requests: () => requests };
}

test('shared header maps boundary values to matching words, colours and icons', async () => {
  const css = readFileSync(join(root, 'assets/css/components/page-header.css'), 'utf8');
  for (const [value, level, label] of [[100,'strong','Strong'], [75,'strong','Strong'],
    [74.9,'fair','Fair'], [40,'fair','Fair'], [39.9,'weak','Weak'], [0.1,'weak','Weak'],
    [0,'zero','No Signal'], [null,'no-data','No Data'], [-1,'no-data','No Data'], [101,'no-data','No Data']]) {
    const h = setup({ latest: async () => reading(value) }); await flush();
    assert.equal(h.nodes.label.textContent, label);
    assert.equal(h.nodes.label.dataset.signalLevel, level);
    assert.equal(h.nodes.icon.attributes.src, `assets/icons/dashboard/wifi-${level}.svg`);
    assert.ok(css.includes(`[data-signal-level="${level}"]`));
    assert.ok(readFileSync(join(root, h.nodes.icon.attributes.src), 'utf8').includes('<svg'));
  }
});

test('old samples, failed requests and delayed component loading never leave Strong visible', async () => {
  let response = reading(90);
  const h = setup({ latest: async () => { if (response instanceof Error) throw response; return response; } });
  await flush(); assert.equal(h.nodes.label.textContent, 'Strong');
  // Expiry is checked without needing another network response.
  Object.assign(response.telemetry.fieldMetadata.communication.qualityPercentage,
    reading(90, 61000).telemetry.fieldMetadata.communication.qualityPercentage);
  h.timers.get(1000)(); assert.equal(h.nodes.label.textContent, 'No Data');
  response = reading(80); h.timers.get(5000)(); await flush();
  h.events['component:loaded']({ detail: { name: 'system-meta' } });
  assert.equal(h.nodes.label.textContent, 'Strong');
  response = Error('offline'); h.timers.get(5000)(); await flush();
  assert.equal(h.nodes.label.textContent, 'No Data');
});

test('robot switch discards a pending response from the previous robot', async () => {
  let finish;
  const h = setup({ latest: id => id === 'a' ? new Promise(resolve => { finish = resolve; }) : Promise.resolve(reading(20)) });
  await flush();
  h.select.value = 'b'; h.events.change({ target: h.select });
  finish(reading(99)); await flush();
  assert.equal(h.nodes.code.textContent, 'Robot B');
  assert.equal(h.nodes.label.textContent, 'Weak');
});

test('page authorization is respected before making robot requests', async () => {
  const h = setup({ allowed: false }); await flush();
  assert.equal(h.requests(), 0); assert.equal(h.nodes.label.textContent, 'No Data');
  assert.equal(h.timers.size, 0);
});

test('all seven pages with system metadata load the same component and API once', () => {
  let count = 0;
  for (const name of readdirSync(root).filter(name => name.endsWith('.html'))) {
    const html = readFileSync(join(root, name), 'utf8');
    if (!html.includes('data-system-meta-container')) continue;
    count++;
    assert.equal(html.split('assets/js/components/system-meta.js').length - 1, 1, name);
    assert.equal(html.split('assets/js/api/robot-api.js').length - 1, 1, name);
    assert.equal(html.split('assets/js/data/robot-data.js').length - 1, 1, name);
    assert.equal(html.split('assets/js/shared/reading-utils.js').length - 1, 1, name);
    assert.ok(html.indexOf('assets/js/api/robot-api.js') < html.indexOf('assets/js/data/robot-data.js'), name);
    assert.ok(html.indexOf('assets/js/shared/reading-utils.js') < html.indexOf('assets/js/data/robot-data.js'), name);
    assert.ok(html.indexOf('assets/js/data/robot-data.js') < html.indexOf('assets/js/components/system-meta.js'), name);
    assert.ok(html.indexOf('assets/js/api/robot-api.js') < html.indexOf('assets/js/components/system-meta.js'), name);
  }
  assert.equal(count, 7);
  assert.ok(!readFileSync(join(root, 'assets/js/pages/telemetry.js'), 'utf8').includes('renderTelemetryHeader'));
  assert.doesNotMatch(source, /aegironRobotApi|\bfetch\s*\(/);
});
