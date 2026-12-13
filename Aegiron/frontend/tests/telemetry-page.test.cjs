const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const source = readFileSync(
  join(__dirname, "../assets/js/pages/telemetry.js"),
  "utf8",
);
const readingUtilsSource = readFileSync(
  join(__dirname, "../assets/js/shared/reading-utils.js"),
  "utf8",
);
// Evaluate the complete page, including its real subscriptions and bindings.
// Only browser scheduling and the shared data source are controlled by the fixture.

class Element {
  constructor() {
    this.children = [];
    this.attributes = {};
    this.dataset = {};
    this.textContent = "";
    this.nodes = new Map();
  }
  setAttribute(key, value) {
    this.attributes[key] = value;
  }
  append(child) {
    this.children.push(child);
  }
  replaceChildren() {
    this.children = [];
  }
  click() {
    this.clicks = (this.clicks ?? 0) + 1;
    this.listeners?.get("click")?.({ target: this });
  }
  addEventListener(name, callback) {
    this.listeners ??= new Map();
    this.listeners.set(name, callback);
  }
  querySelector(key) {
    if (!this.nodes.has(key)) this.nodes.set(key, new Element());
    return this.nodes.get(key);
  }
}
const robot = { id: "robot-1", code: "AEGIRON-01" };
function sample(id) {
  return {
    id,
    observedAt: "2026-09-17T10:00:00.000Z",
    receivedAt: "2026-09-17T10:00:01.000Z",
    orientation: { rollDeg: 0 },
    distanceSensors: { frontCm: 72.5 },
  };
}
function page(number, count = 201, size = 100) {
  return {
    page: number,
    pageSize: size,
    range: "1h",
    snapshot: "one-snapshot",
    totalCount: count,
    totalPages: Math.ceil(count / size),
    windowStart: "2026-09-17T09:00:00.000Z",
    windowEnd: "2026-09-17T10:00:00.000Z",
    samples: Array.from(
      { length: Math.min(size, Math.max(0, count - (number - 1) * size)) },
      (_, i) => sample((number - 1) * size + i + 1),
    ),
  };
}
function setup(api = {}) {
  const lifecycle = { starts: 0, subscribers: [], intervals: [] };
  const elements = new Map(
    [
      ".telemetry-raw-panel",
      "[data-telemetry-export]",
      "[data-telemetry-export-cancel]",
      "[data-telemetry-export-status]",
      "[data-telemetry-export-download]",
      "[data-telemetry-source]",
      "[data-telemetry-time-range]",
      "[data-chart-range]",
      "[data-telemetry-data-rate]",
      "[data-table-previous]",
      "[data-table-next]",
      "[data-table-latest]",
    ].map((key) => [key, new Element()]),
  );
  const document = {
    querySelector: (key) => elements.get(key) ?? null,
    querySelectorAll: (selector) => selector === "[data-telemetry-time-range], [data-chart-range]"
      ? [elements.get("[data-telemetry-time-range]"), elements.get("[data-chart-range]")] : [],
    createElement: () => new Element(),
    createElementNS: () => new Element(),
  };
  const blobs = [];
  const revoked = [];
  const context = vm.createContext({
    document,
    TextEncoder,
    Blob,
    robot,
    URL: {
      createObjectURL: (blob) => {
        blobs.push(blob);
        return `blob:test-${blobs.length}`;
      },
      revokeObjectURL: (url) => revoked.push(url),
    },
    console: { log() {}, error() {}, info() {} },
    window: {
      setInterval(callback, delay) { lifecycle.intervals.push({ callback, delay }); return lifecycle.intervals.length; },
      aegironRobotData: {
        subscribe(callback) { lifecycle.subscribers.push(callback); },
        getSnapshot() { return { robot: null, robots: [], telemetry: null, freshness: null, hasLoaded: false }; },
        start() { lifecycle.starts++; },
      },
      aegironRobotApi: {
        getRobots: async () => [robot],
        getLatestRobotTelemetry: async () => ({ telemetry: null }),
        getRobotTelemetryHistory: async () => ({ samples: [] }),
        getRobotTelemetrySamples: async () => page(1, 0, 50),
        ...api,
      },
    },
    downloads: [],
  });
  vm.runInContext(readingUtilsSource, context);
  vm.runInContext(
    readFileSync(
      join(__dirname, "../assets/js/components/telemetry-widgets.js"),
      "utf8",
    ),
    context,
  );
  vm.runInContext(
    readFileSync(
      join(__dirname, "../assets/js/shared/telemetry-history.js"),
      "utf8",
    ),
    context,
  );
  vm.runInContext(readFileSync(join(__dirname, "../assets/js/shared/telemetry-records.js"), "utf8"), context);
  vm.runInContext(source, context);
  const run = (text) => vm.runInContext(text, context);
  const nativeDownload = run("downloadTelemetryCsv");
  run(
    "telemetryState.robot = robot; telemetryState.robots = [robot]; downloadTelemetryCsv = (parts, filename) => downloads.push({parts, filename});",
  );
  return {
    context,
    elements,
    run,
    state: run("telemetryState"),
    downloads: context.downloads,
    nativeDownload,
    blobs,
    revoked,
    lifecycle,
  };
}
async function flush() {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

test("complete Telemetry bootstrap subscribes once, renders store notifications and wires real controls", async () => {
  const h = setup();
  assert.equal(h.lifecycle.starts, 1);
  assert.equal(h.lifecycle.subscribers.length, 1);
  assert.deepEqual(h.lifecycle.intervals.map(({ delay }) => delay), [1000]);
  assert.ok(h.elements.get("[data-telemetry-export]").listeners.has("click"));
  assert.ok(h.elements.get("[data-telemetry-source]").listeners.has("change"));
  assert.equal(h.state.history, null);
  h.lifecycle.subscribers[0]({ robot: { ...robot, id: "bootstrap-robot" }, robots: [robot], telemetry: sample(5),
    freshness: null, hasLoaded: true, isLoading: false });
  await flush();
  assert.equal(h.state.robot.id, "bootstrap-robot");
  assert.equal(h.state.latest.id, 5);
  for (const key of ["[data-telemetry-time-range]", "[data-chart-range]", "[data-telemetry-data-rate]"]) {
    assert.ok(h.elements.get(key).listeners.has("change"));
  }
  h.elements.get("[data-telemetry-data-rate]").listeners.get("change")({ target: { value: "5" } });
  await flush(); assert.equal(h.state.rate, "5");
  h.elements.get("[data-chart-range]").listeners.get("change")({ target: { value: "6h" } });
  await flush(); assert.equal(h.state.range, "6h");
  const html = readFileSync(join(__dirname, "../telemetry.html"), "utf8");
  for (const name of ["telemetry-history", "telemetry-records"]) {
    assert.ok(html.indexOf(`shared/${name}.js`) < html.indexOf("pages/telemetry.js"));
  }
});

test("Telemetry load, refresh and robot switch never write synthetic telemetry", async () => {
  const h = setup();
  const requests = [];
  h.context.fetch = async (_url, options = {}) => { requests.push(options.method || "GET"); return { ok: true, status: 201, json: async () => ({}) }; };
  h.context.window.location = { hostname: "127.0.0.1", search: "?walk=1" };
  h.run("refreshTelemetry = async () => {}; renderTelemetryMetrics = () => {};");
  h.context.snapshot = { robot, robots: [robot], telemetry: null, freshness: null, hasLoaded: true, isLoading: false };
  h.run("receiveTelemetrySnapshot(snapshot); receiveTelemetrySnapshot(snapshot);");
  h.context.snapshot = { ...h.context.snapshot, robot: { id: "second-robot" } };
  h.run("receiveTelemetrySnapshot(snapshot);");
  await flush();
  assert.equal(requests.filter((method) => method === "POST").length, 0);
});

test("CSV keeps UTC, null cells, zero and all 25 fields, escaping quotes and commas", () => {
  const { run, context } = setup();
  context.samples = [sample(1)];
  const lines = run("buildTelemetryCsv(samples)").split("\r\n");
  assert.equal(lines.length, 2);
  assert.equal(lines[0].split(",").length, 25);
  const cells = lines[1].split(",");
  assert.equal(cells[3], '"0"');
  assert.equal(cells[4], "");
  assert.equal(cells[16], '"72.5"');
  assert.match(cells[1], /Z"$/);
  assert.equal(run("escapeCsvValue('Sensor, \"A\"')"), '"Sensor, ""A"""');
  assert.deepEqual(cells.slice(20), ['', '', '', '', '']);
});
test("runtime CSV columns preserve numbers and neutralize formula prefixes only for strings", () => {
  const h = setup();
  h.context.samples = [{ ...sample(1), orientation: { rollDeg: -2.5 },
    robotState: { currentMode: '\t=2+2', temperatureC: -12.25 },
    ai: { inferenceEngine: '@engine', processingTimeMs: 12.345, objectsDetected: 0 } }];
  const [header, row] = h.run('buildTelemetryCsv(samples)').split('\r\n');
  assert.deepEqual(header.split(',').slice(20), ['"robot_current_mode"', '"robot_temperature_c"',
    '"ai_inference_engine"', '"ai_processing_time_ms"', '"ai_objects_detected"']);
  const cells = row.split(',');
  assert.equal(cells[3], '"-2.5"');
  assert.deepEqual(cells.slice(20), ['"\'\t=2+2"', '"-12.25"', '"\'@engine"', '"12.345"', '"0"']);
  for (const value of ['=engine', ' \t+engine', '\u0000-engine', '\r\n@engine', '-12.25']) {
    h.context.value = value;
    assert.equal(h.run('escapeCsvValue(value)'), '"\'' + value + '"');
  }
  h.context.value = -12.25;
  assert.equal(h.run('escapeCsvValue(value)'), '"-12.25"');
});
test("raw runtime cells display literal text, nullable fields and recorded precision without current-age checks", () => {
  const h = setup();
  h.context.record = { ...sample(1), robotState: { currentMode: '<img src=x onerror=bad()>', temperatureC: -12.25 },
    ai: { inferenceEngine: 'ONNX Runtime', processingTimeMs: 12.345, objectsDetected: 0 },
    gps: { latitude: 1.123456, longitude: -2.654321 } };
  const row = h.run('createTelemetryTableRow(record)');
  assert.equal(row.children.length, 16);
  assert.equal(row.children[8].textContent, '1.123456');
  assert.equal(row.children[9].textContent, '-2.654321');
  assert.deepEqual(row.children.slice(11).map(cell => cell.textContent),
    ['<img src=x onerror=bad()>', '-12.25', 'ONNX Runtime', '12.345', '0']);
  assert.equal(row.children[11].children.length, 0);
  delete h.context.record.robotState; delete h.context.record.ai;
  const empty = h.run('createTelemetryTableRow(record)');
  assert.deepEqual(empty.children.slice(11).map(cell => cell.textContent), ['—', '—', '—', '—', '—']);
  const html = readFileSync(join(__dirname, '../telemetry.html'), 'utf8');
  const table = html.slice(html.indexOf('<table class="data-table telemetry-raw-table">'));
  const headers = table.slice(0, table.indexOf('</thead>'));
  assert.equal((headers.match(/<th scope="col">/g) ?? []).length, 16);
  assert.equal((headers.match(/<col style=/g) ?? []).length, 16);
  assert.match(table, /<td colspan="16">/);
});
test("download creates a UTF-8 CSV blob, keeps a direct link, and releases the previous URL", async () => {
  const h = setup();
  h.nativeDownload(['"sample_id"\r\n"1"\r\n'], "readings.csv");
  const link = h.elements.get("[data-telemetry-export-download]");
  assert.equal(link.download, "readings.csv");
  assert.equal(link.href, "blob:test-1");
  assert.equal(link.clicks, 1);
  const bytes = new Uint8Array(await h.blobs[0].arrayBuffer());
  assert.deepEqual([...bytes.slice(0, 3)], [239, 187, 191]);
  assert.match(await h.blobs[0].text(), /"sample_id"\r\n"1"/);
  h.nativeDownload(["new"], "new.csv");
  assert.deepEqual(h.revoked, ["blob:test-1"]);
});
test("export retrieves every page with the first snapshot and does not change browsing", async () => {
  const calls = [];
  const h = setup({
    getRobotTelemetrySamples: async (...args) => {
      calls.push(args);
      return page(args[2]);
    },
  });
  h.state.table.page = 2;
  h.state.table.isLive = false;
  h.state.table.snapshot = "browsing";
  await h.run("exportTelemetryData()");
  assert.deepEqual(
    calls.map((args) => args[4]),
    [null, "one-snapshot", "one-snapshot"],
  );
  assert.equal(h.downloads.length, 1);
  assert.equal(h.downloads[0].parts.join("").trim().split("\r\n").length, 202);
  assert.equal(h.state.table.snapshot, "browsing");
  assert.equal(h.state.table.page, 2);
  assert.match(h.downloads[0].filename, /^AEGIRON-01-telemetry-1h-/);
  assert.equal(h.state.export.running, false);
});
test("export never downloads partial or inconsistent results", async () => {
  for (const fault of [
    "network",
    "duplicate",
    "snapshot",
    "missing",
    "unauthorized",
  ]) {
    const h = setup({
      getRobotTelemetrySamples: async (_id, _range, n) => {
        if (n === 1) return page(n);
        if (fault === "network") throw Error("offline");
        if (fault === "unauthorized") return null;
        const result = page(n);
        if (fault === "duplicate") result.samples[0].id = 1;
        if (fault === "snapshot") result.snapshot = "changed";
        if (fault === "missing") result.samples.pop();
        return result;
      },
    });
    await h.run("exportTelemetryData()");
    assert.equal(h.downloads.length, 0, fault);
    assert.equal(h.state.export.isError, true, fault);
    assert.equal(h.state.export.running, false);
  }
});
test("cancel and repeated clicks do not create overlapping exports or downloads", async () => {
  let finish;
  let calls = 0;
  const h = setup({
    getRobotTelemetrySamples: () => {
      calls++;
      return new Promise((resolve) => {
        finish = resolve;
      });
    },
  });
  const pending = h.run("exportTelemetryData()");
  await h.run("exportTelemetryData()");
  h.run("cancelTelemetryExport()");
  finish(page(1));
  await pending;
  assert.equal(calls, 1);
  assert.equal(h.downloads.length, 0);
  assert.equal(h.state.export.isError, false);
  assert.match(h.state.export.message, /cancelled/);
});
test("empty export reports no data without creating a misleading file", async () => {
  const h = setup({ getRobotTelemetrySamples: async () => page(1, 0) });
  await h.run("exportTelemetryData()");
  assert.equal(h.downloads.length, 0);
  assert.match(h.state.export.message, /No telemetry/);
});
test("table paging preserves snapshot and pauses periodic table requests", async () => {
  const calls = [];
  const h = setup({
    getRobotTelemetrySamples: async (...args) => {
      calls.push(args);
      return page(args[2], 101, 50);
    },
  });
  await h.run("loadTelemetryTable(robot.id)");
  const panel = h.elements.get(".telemetry-raw-panel");
  const row = panel.querySelector("[data-telemetry-table-body]").children[0];
  assert.equal(row.children.length, 16);
  assert.equal(row.children[1].textContent, "0");
  assert.equal(row.children[2].textContent, "—");
  h.run("changeTelemetryTablePage(1)");
  await flush();
  assert.equal(calls[1][4], "one-snapshot");
  assert.equal(h.state.table.page, 2);
  assert.equal(h.state.table.isLive, false);
  await h.run("initializeTelemetry()");
  assert.equal(calls.length, 2);
  h.run("returnToLatestTelemetry()");
  await flush();
  assert.equal(calls[2][4], null);
  assert.equal(h.state.table.page, 1);
  assert.equal(h.state.table.isLive, true);
});
test("changing range invalidates pending table data", async () => {
  let finish;
  const h = setup({
    getRobotTelemetrySamples: () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  });
  const pending = h.run("loadTelemetryTable(robot.id)");
  h.run('telemetryState.range="6h";resetTelemetryTable();');
  finish(page(1, 2, 50));
  await pending;
  assert.equal(h.state.table.data, null);
  assert.equal(h.state.table.isLoading, false);
});
test("shared snapshots update cards and invalidate old records after robot changes", () => {
  const h = setup();
  const second = { id: "robot-2", code: "AEGIRON-02" };
  h.context.snapshot = {
    robots: [robot, second],
    robot,
    telemetry: sample(1),
    freshness: { staleAfterMs: 60000 },
    hasLoaded: true,
    isLoading: false,
    error: null,
  };
  h.run("applyTelemetrySnapshot(snapshot)");
  assert.equal(h.state.latest.id, 1);
  h.state.table.page = 2;
  h.state.table.isLive = false;
  h.run("applyTelemetrySnapshot(snapshot)");
  assert.equal(h.state.table.page, 2);
  assert.equal(h.state.table.isLive, false);
  h.context.snapshot.robot = second;
  h.context.snapshot.telemetry = null;
  h.run("applyTelemetrySnapshot(snapshot)");
  assert.equal(h.state.table.page, 1);
  assert.equal(h.state.latest, null);
  h.context.snapshot = {
    robots: [],
    robot: null,
    telemetry: null,
    freshness: null,
    hasLoaded: true,
    error: "offline",
  };
  h.run("applyTelemetrySnapshot(snapshot)");
  assert.equal(h.state.table.data, null);
  assert.match(h.state.table.error, /Could not load/);
});

test("freshness expires in the browser even before another server response arrives", () => {
  const h = setup();
  const now = Date.now();
  h.state.freshness = { staleAfterMs: 60000 };
  const date = new Date(now - 61000).toISOString();
  h.state.latest = {
    robotBattery: { percentage: 0 },
    fieldMetadata: {
      robotBattery: {
        percentage: { isStale: false, observedAt: date, receivedAt: date },
      },
    },
  };
  assert.equal(
    h.run('getFreshTelemetryValue("robotBattery","percentage")'),
    null,
  );
  h.state.latest.fieldMetadata.robotBattery.percentage.observedAt = new Date(
    now,
  ).toISOString();
  h.state.latest.fieldMetadata.robotBattery.percentage.receivedAt = new Date(
    now,
  ).toISOString();
  assert.equal(h.run('getFreshTelemetryValue("robotBattery","percentage")'), 0);
});
test("GPS rejects mixed coordinate pairs and keeps a visible extent for a single point", () => {
  const h = setup();
  const metadata = { sampleId: 1, observedAt: "2026-09-17T10:00:00Z" };
  h.state.history = {
    samples: [
      {
        gps: { latitude: 0, longitude: 0 },
        fieldMetadata: {
          gps: { latitude: metadata, longitude: { ...metadata, sampleId: 2 } },
        },
      },
    ],
  };
  assert.equal(h.run("getGpsHistoryPoints()[0]"), null);
  h.state.history.samples[0].fieldMetadata.gps.longitude.sampleId = 1;
  const position = h.run(
    "getGpsHistoryPosition(getGpsHistoryPoints()[0],getGpsHistoryBounds(getGpsHistoryPoints()))",
  );
  assert.equal(position.x, 248);
  assert.equal(position.y, 64);
});

const apiSource = readFileSync(
  join(__dirname, "../assets/js/api/robot-api.js"),
  "utf8",
);
test("samples API encodes the snapshot and requests authenticated original records", async () => {
  let requested, options;
  const window = {
    location: { hostname: "127.0.0.1" },
    AbortController,
    setTimeout: () => 1,
    clearTimeout() {},
    fetch: async (url, opts) => {
      requested = url;
      options = opts;
      return { status: 200, ok: true, json: async () => ({ ...page(2, 201, 100), range: "6h", snapshot: "abc+/=" }) };
    },
  };
  vm.runInNewContext(apiSource, { window, URLSearchParams });
  await window.aegironRobotApi.getRobotTelemetrySamples(
    "robot-1",
    "6h",
    2,
    100,
    "abc+/=",
  );
  const url = new URL(requested);
  assert.equal(url.pathname, "/api/robots/robot-1/telemetry/samples");
  assert.equal(url.searchParams.get("snapshot"), "abc+/=");
  assert.equal(url.searchParams.get("range"), "6h");
  assert.equal(options.credentials, "include");
});
test("samples API rejects malformed pagination instead of rendering it", async () => {
  const window = {
    location: { hostname: "127.0.0.1" },
    AbortController,
    setTimeout: () => 1,
    clearTimeout() {},
    fetch: async () => ({
      status: 200,
      ok: true,
      json: async () => ({ ...page(1), totalPages: -1 }),
    }),
  };
  vm.runInNewContext(apiSource, { window, URLSearchParams });
  await assert.rejects(
    window.aegironRobotApi.getRobotTelemetrySamples("robot-1"),
    (error) => error.code === "INVALID_TELEMETRY_SAMPLES_RESPONSE",
  );
});
