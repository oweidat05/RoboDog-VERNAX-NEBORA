const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');

// Small DOM fixture with descendant selectors; the renderer itself is unmodified.
class Element {
  constructor(classes = '', attributes = {}, children = []) {
    this.attributes = { class: classes, ...attributes }; this.children = children;
    this.dataset = {}; this.textContent = ''; this.listeners = {};
    for (const [key, value] of Object.entries(attributes)) if(key.startsWith('data-')) this.dataset[key.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = value;
    this.style = { setProperty(key, value) { this[key] = value; } };
    this.classList = {
      contains: name => this.attributes.class.split(' ').includes(name),
      toggle: (name, enabled) => {
        const names = new Set(this.attributes.class.split(' ').filter(Boolean));
        if (enabled) names.add(name); else names.delete(name);
        this.attributes.class = [...names].join(' ');
      },
    };
  }
  matches(selector) {
    if(selector.startsWith('.')) return this.classList.contains(selector.slice(1));
    const [, key, value] = selector.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
    return Object.hasOwn(this.attributes, key) && (value === undefined || this.attributes[key] === value);
  }
  querySelectorAll(selector) {
    const choices = selector.split(',').map(s => s.trim());
    return this.children.flatMap(child => [...(choices.some(s => child.matches(s)) ? [child] : []), ...child.querySelectorAll(selector)]);
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
  setAttribute(key, value) { this.attributes[key] = value; }
  removeAttribute(key) { delete this.attributes[key]; }
  addEventListener(name, fn) { (this.listeners[name] ??= []).push(fn); }
  click() { for (const fn of this.listeners.click ?? []) fn(); }
}
const el = (...args) => new Element(...args);
function setup() {
  let now = Date.parse('2026-09-18T12:00:00Z'); const opened = [];
  class Clock extends Date { static now() { return now; } }
  const window = { open: (...args) => opened.push(args) };
  const context = vm.createContext({ window, Date: Clock });
  for (const file of ['shared/reading-utils.js', 'components/telemetry-widgets.js']) vm.runInContext(readFileSync(join(__dirname, '../assets/js', file), 'utf8'), context);
  const battery = el('', {'data-metric':'robot-battery'}, [el('battery-indicator__value'), el('battery-indicator__fill')]);
  const ring = el('progress-ring progress-ring--arc', {}, [el('progress-ring__value'), el('progress-ring__label')]);
  const gauge = el('', {'data-metric':'robot-battery'}, [ring]);
  const communication = el('', {'data-metric':'communication-quality'}, [el('', {'data-metric-value':''}), el('telemetry-quality-status')]);
  const distances = ['frontCm','leftCm','rightCm','rearCm'].map(field => {
    const title = el('obstacle-reading-title'); title.textContent = field;
    return el('', {'data-distance-field':field}, [title, el('obstacle-distance'), el('obstacle-gauge', {}, [el('obstacle-gauge-status')])]);
  });
  const latitude = el('', {'data-gps-field':'latitude'}); const longitude = el('', {'data-gps-field':'longitude'});
  const button = el('', {'data-gps-map-button':''}); const status = el('', {'data-gps-status':''});
  const runtimeNode = (group, field) => el('robot-info-value robot-info-value-unavailable', {
    'data-runtime-group': group, 'data-runtime-field': field,
    title: 'Current reading unavailable.',
  });
  const modes = [runtimeNode('robotState', 'currentMode'), runtimeNode('robotState', 'currentMode')];
  const temperature = runtimeNode('robotState', 'temperatureC');
  const ai = ['inferenceEngine', 'processingTimeMs', 'objectsDetected'].map(field => runtimeNode('ai', field));
  const inferenceValues = ['inferenceEngine', 'processingTimeMs', 'objectsDetected']
    .map(field => el('', { 'data-inference-field': field }));
  const inferenceMessage = el('', { 'data-inference-message': '' });
  const observed = el('', { 'data-inference-observed': '' });
  const details = el('', { 'data-inference-details': '' }, [...inferenceValues, inferenceMessage, observed]);
  details.hidden = true;
  const toggle = el('', { 'data-inference-details-toggle': '', 'aria-expanded': 'false' });
  const root = el('', {}, [battery, gauge, communication, ...distances, latitude, longitude, button, status,
    ...modes, temperature, ...ai, toggle, details]);
  const telemetry = { robotBattery:{percentage:83.5, voltageV:12.41}, communication:{qualityPercentage:40},
    distanceSensors:{frontCm:0,leftCm:114,rightCm:96,rearCm:128}, gps:{latitude:0,longitude:0},
    robotState:{currentMode:'Idle',temperatureC:0}, ai:{inferenceEngine:'ONNX Runtime',processingTimeMs:0,objectsDetected:0} };
  telemetry.fieldMetadata = {};
  for(const [group, fields] of Object.entries(telemetry)) if(group!=='fieldMetadata') {
    telemetry.fieldMetadata[group] = Object.fromEntries(Object.keys(fields).map(field => [field,{sampleId:1,observedAt:new Date(now).toISOString(),receivedAt:new Date(now).toISOString(),isStale:false}]));
  }
  const snapshot = {robot:{id:'robot-1'},telemetry, freshness:{staleAfterMs:60000}};
  return { root, battery, ring, communication, distances, latitude, longitude, button, status, snapshot, opened,
    modes, temperature, ai, toggle, details, inferenceValues, inferenceMessage, observed,
    readings: window.aegironReadings,
    render: () => window.aegironTelemetryWidgets.render(root, snapshot), advance: ms => { now += ms; } };
}

test('repeated battery widgets agree and arc, communication and four distance gauges use current values', () => {
  const h=setup(); h.render();
  assert.equal(h.battery.querySelector('.battery-indicator__value').textContent, '83.5%');
  assert.equal(h.ring.querySelector('.progress-ring__value').textContent, '83.5%');
  assert.equal(h.ring.style['--ring-progress'], '62.625%');
  assert.equal(h.ring.attributes['aria-valuenow'], '83.5');
  assert.equal(h.communication.querySelector('.telemetry-quality-status').textContent, 'Fair');
  assert.deepEqual(h.distances.map(card => card.querySelector('.obstacle-distance').textContent), ['0.0 cm','114.0 cm','96.0 cm','128.0 cm']);
  assert.equal(h.distances[0].querySelector('.obstacle-gauge').attributes.role,'meter');
});

test('expiry clears cached numbers, meter claims and map access without another response', () => {
  const h=setup(); h.render(); h.advance(60000); h.render();
  assert.equal(h.battery.querySelector('.battery-indicator__value').textContent,'—');
  assert.equal(h.ring.attributes.role,'img'); assert.equal(h.ring.attributes['aria-valuenow'],undefined);
  assert.equal(h.ring.style['--ring-progress'],'0%');
  for(const card of h.distances) { assert.equal(card.querySelector('.obstacle-distance').textContent,'—'); assert.equal(card.dataset.state,'no-data'); }
  assert.equal(h.button.disabled,true); assert.equal(h.latitude.textContent,'—');
});

test('missing and invalid fields stay absent while independent fresh fields remain usable', () => {
  const h=setup(); h.snapshot.telemetry.robotBattery.percentage=101;
  h.snapshot.telemetry.distanceSensors.frontCm=-1;
  h.snapshot.telemetry.fieldMetadata.distanceSensors.leftCm.isStale=true;
  h.snapshot.telemetry.communication.qualityPercentage=0; h.render();
  assert.equal(h.battery.querySelector('.battery-indicator__value').textContent,'—');
  assert.deepEqual(h.distances.map(card => card.querySelector('.obstacle-distance').textContent), ['—','—','96.0 cm','128.0 cm']);
  assert.equal(h.communication.querySelector('.telemetry-quality-status').textContent,'No Signal');
  h.snapshot.telemetry=null; h.render();
  assert.equal(h.communication.querySelector('[data-metric-value]').textContent,'—'); assert.equal(h.button.disabled,true);
});

test('GPS requires one sample, supports zero coordinates, binds once and checks freshness at click time', () => {
  const h=setup(); h.render(); h.render();
  assert.equal(h.latitude.textContent,'0.000000° N'); assert.equal(h.button.disabled,false);
  h.button.click(); assert.equal(h.opened.length,1); assert.match(h.opened[0][0],/query=0%2C0$/);
  h.snapshot.telemetry.fieldMetadata.gps.longitude.sampleId=2; h.render();
  assert.equal(h.longitude.textContent,'—'); assert.equal(h.latitude.textContent,'—'); assert.equal(h.button.disabled,true);
  h.snapshot.telemetry.fieldMetadata.gps.longitude.sampleId=1; h.render(); h.advance(60000); h.button.click();
  assert.equal(h.opened.length,1); assert.equal(h.button.disabled,true);
});

test('all three page templates load shared widgets once and bind each of the four distance directions', () => {
  for(const page of ['dashboard','live-monitoring','telemetry']) {
    const html=readFileSync(join(__dirname,'..',page+'.html'),'utf8');
    assert.equal((html.match(/src="assets\/js\/components\/telemetry-widgets.js"/g)??[]).length,1);
    assert.ok(html.indexOf('assets/js/components/telemetry-widgets.js')<html.indexOf(`assets/js/pages/${page}.js`));
    for(const direction of ['frontCm','leftCm','rightCm','rearCm']) assert.equal((html.match(new RegExp(`data-distance-field="${direction}"`,'g'))??[]).length,1);
    assert.doesNotMatch(html,/Ultrasonic|Min Safe Distance/);
  }
});

test('runtime readings agree across repeated modes, retain zero and clear unavailable styling', () => {
  const h = setup(); h.render();
  assert.deepEqual(h.modes.map(node => node.textContent), ['Idle', 'Idle']);
  assert.equal(h.temperature.textContent, '0.00°C');
  assert.deepEqual(h.ai.map(node => node.textContent), ['ONNX Runtime', '0.000 ms', '0']);
  for (const node of [...h.modes, h.temperature, ...h.ai]) {
    assert.equal(node.classList.contains('robot-info-value-unavailable'), false);
    assert.equal(node.classList.contains('robot-info-value-online'), false);
    assert.equal(node.attributes.title, undefined);
    assert.equal(node.dataset.available, 'true');
  }
  h.snapshot.telemetry.robotState.temperatureC = -273.15; h.render();
  assert.equal(h.temperature.textContent, '-273.15°C');
});

test('runtime text uses bounded fresh readings and remains literal in both summary and details', () => {
  const h = setup();
  h.snapshot.telemetry.robotState.currentMode = '<img src=x onerror=bad()>';
  h.snapshot.telemetry.ai.inferenceEngine = '<script>bad()</script>';
  h.render(); h.toggle.click();
  assert.equal(h.modes[0].textContent, '<img src=x onerror=bad()>');
  assert.equal(h.ai[0].textContent, '<script>bad()</script>');
  assert.equal(h.inferenceValues[0].textContent, '<script>bad()</script>');
  assert.equal(h.modes[0].children.length, 0);
  assert.equal(h.inferenceValues[0].children.length, 0);
  const read = h.readings.getFreshTextReading;
  h.snapshot.telemetry.robotState.currentMode = '  Idle  ';
  assert.equal(read(h.snapshot, 'robotState', 'currentMode', 50), 'Idle');
  for (const value of ['', '   ', 'x'.repeat(51), 0, null]) {
    h.snapshot.telemetry.robotState.currentMode = value;
    assert.equal(read(h.snapshot, 'robotState', 'currentMode', 50), null);
    h.render(); assert.equal(h.modes[0].textContent, 'No Data');
  }
  h.snapshot.telemetry.robotState.currentMode = 'Idle';
  assert.equal(read(h.snapshot, 'robotState', 'currentMode', 0), null);
  h.snapshot.telemetry.fieldMetadata.robotState.currentMode.isStale = true;
  assert.equal(read(h.snapshot, 'robotState', 'currentMode', 50), null);
  h.snapshot.telemetry.fieldMetadata.robotState.currentMode.isStale = false;
  h.snapshot.telemetry.fieldMetadata.robotState.currentMode.receivedAt = 'invalid';
  assert.equal(read(h.snapshot, 'robotState', 'currentMode', 50), null);
});

test('inference disclosure binds once, reports the frame observation and expires while open', () => {
  const h = setup(); h.render(); h.render();
  assert.equal(h.toggle.listeners.click.length, 1);
  h.toggle.click();
  assert.equal(h.details.hidden, false);
  assert.equal(h.toggle.attributes['aria-expanded'], 'true');
  assert.deepEqual(h.inferenceValues.map(node => node.textContent), ['ONNX Runtime', '0.000 ms', '0']);
  assert.equal(h.observed.attributes.datetime, h.snapshot.telemetry.fieldMetadata.ai.inferenceEngine.observedAt);
  h.advance(60000); h.render();
  assert.equal(h.details.hidden, false);
  assert.equal(h.inferenceMessage.textContent, 'No current inference data');
  assert.equal(h.observed.textContent, '—');
  assert.equal(h.observed.attributes.datetime, undefined);
  for (const node of [...h.modes, h.temperature, ...h.ai, ...h.inferenceValues]) assert.equal(node.textContent, 'No Data');
  h.toggle.click(); assert.equal(h.details.hidden, true);
  assert.equal(h.toggle.attributes['aria-expanded'], 'false');
  h.toggle.click(); assert.equal(h.details.hidden, false);
  assert.equal(h.opened.length, 0);
});

test('opening inference details rechecks expiry even before the display timer runs', () => {
  const h = setup(); h.render(); h.advance(60000); h.toggle.click();
  assert.equal(h.details.hidden, false);
  assert.equal(h.inferenceMessage.textContent, 'No current inference data');
  assert.ok(h.ai.every(node => node.textContent === 'No Data'));
});

test('inference summaries require one complete valid frame and never assemble different samples', () => {
  const changes = [
    h => { h.snapshot.telemetry.fieldMetadata.ai.objectsDetected.sampleId = 2; },
    h => { h.snapshot.telemetry.fieldMetadata.ai.processingTimeMs.observedAt = '2026-09-18T11:59:59Z'; },
    h => { h.snapshot.telemetry.fieldMetadata.ai.processingTimeMs.receivedAt = '2026-09-18T11:59:59Z'; },
    h => { h.snapshot.telemetry.fieldMetadata.ai.inferenceEngine.sampleId = null; },
    h => { h.snapshot.telemetry.fieldMetadata.ai.objectsDetected.isStale = true; },
    h => { h.snapshot.telemetry.ai.inferenceEngine = 'x'.repeat(101); },
    h => { h.snapshot.telemetry.ai.processingTimeMs = -1; },
    h => { h.snapshot.telemetry.ai.processingTimeMs = 10000000; },
    h => { h.snapshot.telemetry.ai.objectsDetected = -1; },
    h => { h.snapshot.telemetry.ai.objectsDetected = 0.5; },
    h => { h.snapshot.telemetry.ai.objectsDetected = 2147483648; },
    h => { h.snapshot.telemetry.ai.objectsDetected = null; },
  ];
  for (const change of changes) {
    const h = setup(); change(h); h.render(); h.toggle.click();
    assert.ok(h.ai.every(node => node.textContent === 'No Data'));
    assert.ok(h.inferenceValues.every(node => node.textContent === 'No Data'));
    assert.equal(h.inferenceMessage.textContent, 'No current inference data');
    assert.equal(h.observed.attributes.datetime, undefined);
    assert.equal(h.temperature.textContent, '0.00°C');
  }
});

test('robot state fields expire independently and reject invalid temperatures', () => {
  const h = setup();
  h.snapshot.telemetry.fieldMetadata.robotState.currentMode.isStale = true;
  h.render();
  assert.equal(h.modes[0].textContent, 'No Data');
  assert.equal(h.temperature.textContent, '0.00°C');
  for (const value of [-273.16, 10000, NaN, Infinity, '0', null]) {
    h.snapshot.telemetry.robotState.temperatureC = value; h.render();
    assert.equal(h.temperature.textContent, 'No Data');
    assert.equal(h.temperature.classList.contains('robot-info-value-unavailable'), true);
  }
});

test('cleared telemetry and robot changes collapse prior details, while an empty panel can still open', () => {
  const h = setup(); h.render(); h.toggle.click();
  h.snapshot.telemetry = null; h.render();
  assert.equal(h.details.hidden, true);
  assert.equal(h.toggle.attributes['aria-expanded'], 'false');
  assert.ok(h.ai.every(node => node.textContent === 'No Data'));
  h.toggle.click(); h.render();
  assert.equal(h.details.hidden, false);
  assert.equal(h.inferenceMessage.textContent, 'No current inference data');
  h.snapshot.robot = { id: 'robot-2' }; h.render();
  assert.equal(h.details.hidden, true);
  assert.equal(h.toggle.listeners.click.length, 1);
});

test('actual runtime rows start unavailable and inference disclosure has an accessible target', () => {
  for (const page of ['dashboard', 'live-monitoring']) {
    const html = readFileSync(join(__dirname, '..', page + '.html'), 'utf8');
    assert.match(html, /data-runtime-group="robotState" data-runtime-field="currentMode"[^>]*>No Data<\/dd>/);
    if (page === 'dashboard') assert.match(html, /data-runtime-field="temperatureC"[^>]*>No Data<\/dd>/);
    else {
      for (const field of ['inferenceEngine', 'processingTimeMs', 'objectsDetected']) {
        assert.match(html, new RegExp(`data-runtime-group="ai" data-runtime-field="${field}"[^>]*>No Data<\\/dd>`));
      }
      assert.match(html, /data-inference-details-toggle[\s\S]*?aria-controls="live-inference-details"[\s\S]*?aria-expanded="false"/);
      assert.match(html, /id="live-inference-details"[\s\S]*?data-inference-details[\s\S]*?aria-labelledby="live-inference-details-title"[\s\S]*?hidden/);
    }
  }
});
