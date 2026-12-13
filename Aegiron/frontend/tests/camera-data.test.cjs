const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");
const source = (file) => readFileSync(join(__dirname, "../assets/js", file), "utf8");
const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
const camera = (id) => ({ id: id + "-cam", code: "CAM-" + id, name: "Camera " + id });
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
};

function setup(allowed = true) {
  let robot = { id: "A" };
  let respond = async (id) => [camera(id)];
  const listeners = new Set();
  const calls = [];
  const window = {
    AegironPageAccess: { ready: Promise.resolve({ allowed }) },
    aegironRobotApi: {
      getRobotCameras(id) { calls.push(id); return respond(id); },
    },
    aegironRobotData: {
      subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
      getSnapshot: () => ({ robot }),
      start() {},
      stop() { throw Error("Camera manager must not stop shared robot data"); },
    },
  };
  require("./support/data-errors.cjs")(window);
  const context = vm.createContext({ window, console });
  vm.runInContext(source("data/camera-data.js"), context);
  return {
    window, context, calls, listeners, data: window.aegironCameraData,
    respond(fn) { respond = fn; },
    select(id) {
      robot = id ? { id } : null;
      for (const fn of listeners) fn({ robot });
    },
  };
}

test("camera manager starts once, isolates snapshot mutations and refreshes without duplicate requests", async () => {
  const h = setup();
  h.data.start(); h.data.start(); await flush();
  assert.equal(h.listeners.size, 1);
  assert.deepEqual(h.calls, ["A"]);
  const snapshot = h.data.getSnapshot();
  snapshot.cameras[0].name = "Changed";
  snapshot.cameras.push(camera("extra"));
  assert.equal(h.data.getSnapshot().cameras[0].name, "Camera A");
  assert.equal(h.data.getSnapshot().cameras.length, 1);
  h.select("A"); await flush();
  assert.equal(h.calls.length, 1);
  const pending = deferred(); h.respond(() => pending.promise);
  const refresh = h.data.refresh(); h.data.refresh(); await flush();
  assert.equal(h.calls.length, 2);
  pending.resolve([]); await refresh;
  assert.equal(h.data.getSnapshot().cameras.length, 0);
  assert.equal(h.data.getSnapshot().hasLoaded, true);
  assert.equal(h.data.getSnapshot().error, null);
});

test("camera errors clear old records and an explicit retry recovers", async () => {
  const h = setup(); h.data.start(); await flush();
  h.respond(async () => { throw Error("Unavailable"); });
  await h.data.refresh();
  assert.equal(h.data.getSnapshot().cameras.length, 0);
  assert.equal(h.data.getSnapshot().error.message, "Unavailable");
  h.select("A"); await flush();
  assert.equal(h.calls.length, 2, "robot telemetry updates must not repeatedly retry failed camera requests");
  h.respond(async () => [camera("A")]); await h.data.refresh();
  assert.equal(h.data.getSnapshot().error, null);
  assert.equal(h.data.getSnapshot().cameras.length, 1);
});

test("late A replies cannot overwrite B or a newer A selection, or revive stopped state", async () => {
  const h = setup(); const pending = deferred();
  h.respond(() => pending.promise); h.data.start(); await flush();
  h.respond(async (id) => [camera(id)]);
  h.select("B"); await flush();
  assert.equal(h.data.getSnapshot().cameras[0].code, "CAM-B");
  h.select("A"); await flush();
  pending.resolve([camera("obsolete")]); await flush();
  assert.equal(h.data.getSnapshot().cameras[0].code, "CAM-A");
  const stopped = deferred(); h.respond(() => stopped.promise);
  const refresh = h.data.refresh(); await flush(); h.data.stop();
  stopped.resolve([camera("old")]); await refresh;
  assert.equal(h.data.getSnapshot().robotId, null);
  assert.equal(h.data.getSnapshot().cameras.length, 0);
  assert.equal(h.listeners.size, 0);
  h.respond(async (id) => [camera(id)]); h.data.start(); await flush();
  assert.equal(h.data.getSnapshot().cameras[0].code, "CAM-A");
  h.select(null);
  assert.equal(h.data.getSnapshot().cameras.length, 0);
});

test("denied page access makes no camera request and an authentication redirect clears records", async () => {
  const denied = setup(false); denied.data.start(); await flush();
  assert.equal(denied.calls.length, 0);
  assert.equal(denied.data.getSnapshot().error.status, 403);
  const h = setup(); h.data.start(); await flush();
  h.respond(async () => null); await h.data.refresh();
  assert.equal(h.data.getSnapshot().error.status, 401);
  assert.equal(h.data.getSnapshot().cameras.length, 0);
});

function mount(h) {
  const element = () => ({
    textContent: "", value: "", dataset: {}, attributes: {}, handlers: {}, children: [],
    addEventListener(name, fn) { this.handlers[name] = fn; },
    setAttribute(name, value) { this.attributes[name] = value; },
    replaceChildren(...children) { this.children = children; },
  });
  const code = element(), name = element(), reload = element(), select = element(), media = element();
  const nodes = { "[data-camera-code]": code, "[data-camera-name]": name,
    "[data-camera-reload]": reload, ".camera-feed-media": media };
  const panel = { dataset: {}, querySelector: (selector) => nodes[selector] ?? null };
  h.context.document = {
    querySelectorAll: (selector) => selector === ".camera-panel" ? [panel] : [],
    getElementById: (id) => id === "live-camera-select" ? select : null,
    createElement: element,
  };
  vm.runInContext(source("components/camera-feed.js"), h.context);
  return { code, name, reload, select, media, panel };
}

test("camera component starts automatically, renders text safely, supports selection, errors and empty lists", async () => {
  const h = setup();
  h.respond(async () => [camera("one"), { ...camera("two"), name: "<img src=x>" }]);
  const ui = mount(h); await flush();
  assert.equal(h.calls.length, 1);
  assert.equal(ui.code.textContent, "CAM-one");
  assert.equal(ui.name.textContent, "Camera one");
  assert.equal(ui.select.children.length, 2);
  ui.select.value = "two-cam"; ui.select.handlers.change();
  assert.equal(ui.name.textContent, "<img src=x>");
  assert.equal(ui.panel.dataset.cameraId, "two-cam");
  assert.match(ui.media.attributes["aria-label"], /CAM-two/);
  assert.equal(ui.media.attributes.src, undefined, "metadata must not start or imply video playback");
  ui.reload.handlers.click(); await flush();
  assert.equal(ui.panel.dataset.cameraId, "two-cam", "reload preserves an available selection");
  h.respond(async () => { throw Error("offline"); });
  ui.reload.handlers.click(); await flush();
  assert.equal(ui.code.textContent, "Camera list unavailable");
  assert.equal(ui.name.textContent, "");
  assert.equal(ui.reload.textContent, "Retry cameras");
  assert.equal(ui.select.disabled, true);
  h.respond(async () => []); ui.reload.handlers.click(); await flush();
  assert.equal(ui.code.textContent, "No cameras registered");
  h.select(null);
  assert.equal(ui.code.textContent, "No camera selected");
  assert.equal(ui.reload.disabled, true);
});

test("changing robot hides pending camera metadata and page scripts load dependencies once in order", async () => {
  const h = setup(); const ui = mount(h); await flush();
  const pending = deferred(); h.respond(() => pending.promise); h.select("B"); await flush();
  assert.equal(ui.code.textContent, "Loading cameras…");
  assert.equal(ui.name.textContent, "");
  assert.equal(ui.reload.disabled, true);
  pending.resolve([camera("B")]); await flush();
  assert.equal(ui.code.textContent, "CAM-B");
  for (const page of ["dashboard", "live-monitoring"]) {
    const html = readFileSync(join(__dirname, "..", page + ".html"), "utf8");
    let index = -1;
    for (const path of ["api/robot-api.js", "data/robot-data.js", "data/camera-data.js", "components/camera-feed.js"]) {
      const tag = `src="assets/js/${path}"`;
      assert.equal(html.split(tag).length - 1, 1);
      assert.ok(html.indexOf(tag) > index); index = html.indexOf(tag);
    }
    assert.match(html, /data-camera-code/);
    assert.match(html, /data-camera-name/);
    assert.match(html, /data-camera-reload/);
  }
});
