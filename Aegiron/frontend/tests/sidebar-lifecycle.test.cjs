const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const jsRoot = join(__dirname, "../assets/js");
const helper = readFileSync(join(jsRoot, "shared/auth-request.js"), "utf8");
const sidebar = readFileSync(join(jsRoot, "components/sidebar.js"), "utf8");
const response = (status, data = {}) => ({ status, ok: status >= 200 && status < 300, json: async () => data });
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

function deferred() {
  let resolve;
  const promise = new Promise((yes) => { resolve = yes; });
  return { promise, resolve };
}

async function bounded(promise) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((resolve) => { timer = setTimeout(() => resolve("UNSETTLED"), 60); })]);
  } finally { clearTimeout(timer); }
}

function fixture(fetcher) {
  const events = new Map();
  const documentEvents = new Map();
  const notifications = [];
  const redirects = [];
  const calls = [];
  const body = { dataset: {}, setAttribute(name, value) { this.dataset[name] = value; } };
  const button = {
    dataset: {}, disabled: false,
    addEventListener(name, fn) { this[name] = fn; },
    insertAdjacentElement(_where, node) { this.feedback = node; },
  };
  const document = {
    body,
    querySelector(selector) { return selector === ".sidebar-logout-button" ? button : null; },
    querySelectorAll() { return []; }, getElementById() { return null; },
    createElement() { return { textContent: "", setAttribute() {} }; },
    addEventListener(name, fn) { const set = documentEvents.get(name) || new Set(); set.add(fn); documentEvents.set(name, set); },
    dispatchEvent(event) {
      notifications.push({ ...event.detail, visibleStateDuringEvent: body.dataset["data-page-access-state"] });
      for (const fn of documentEvents.get(event.type) || []) fn(event);
      return true;
    },
  };
  const window = {
    AbortController, setTimeout, clearTimeout,
    CustomEvent: class { constructor(type, options) { this.type = type; this.detail = options.detail; } },
    location: { hostname: "127.0.0.1", pathname: "/user-management.html", replace(path) { redirects.push(path); } },
    addEventListener(name, fn) { const set = events.get(name) || new Set(); set.add(fn); events.set(name, set); },
    removeEventListener(name, fn) { events.get(name)?.delete(fn); },
    fetch(url, options) { calls.push({ url, options }); return fetcher(url, options); },
  };
  const context = vm.createContext({ window, document, console });
  vm.runInContext(helper, context);
  vm.runInContext(sidebar, context);
  return {
    window, body, button, calls, notifications, redirects,
    hide() { for (const fn of [...events.get("pagehide") || []]) fn({ persisted: true }); },
    show() { for (const fn of [...events.get("pageshow") || []]) fn({ persisted: true }); },
  };
}

test("pagehide during authentication settles the old access promise without a self-cycle", async () => {
  const auth = deferred();
  const h = fixture(() => auth.promise);
  const old = h.window.AegironPageAccess.ready;
  h.hide(); auth.resolve(response(200, { user: { id: "prior-root", role: "ROOT" } }));
  const result = await bounded(old);
  assert.notEqual(result, "UNSETTLED", "invalidating the check must not make it adopt its own promise");
  assert.equal(result.allowed, false);
  assert.equal(h.notifications.some((event) => event.state === "allowed"), false);
});

test("Logout while authentication is pending settles old access denied and never reauthorizes", async () => {
  const auth = deferred();
  const h = fixture((url) => url.endsWith("/logout") ? Promise.resolve(response(200)) : auth.promise);
  const old = h.window.AegironPageAccess.ready;
  await h.button.click({ preventDefault() {} });
  auth.resolve(response(200, { user: { id: "prior-root", role: "ROOT" } }));
  const result = await bounded(old);
  assert.notEqual(result, "UNSETTLED");
  assert.equal(result.allowed, false);
  assert.deepEqual(h.redirects, ["index.html"]);
  assert.equal(h.notifications.some((event) => event.state === "allowed"), false);
});

test("accepted principal is notified before the restored privileged layout becomes allowed", async () => {
  const h = fixture(() => Promise.resolve(response(200, { user: { id: "current-root", role: "ROOT" } })));
  const result = await h.window.AegironPageAccess.ready;
  assert.equal(result.allowed, true);
  const allowed = h.notifications.filter((event) => event.state === "allowed");
  assert.equal(allowed.length, 1);
  assert.equal(allowed[0].user.id, "current-root");
  assert.equal(allowed[0].visibleStateDuringEvent, "checking");
  assert.equal(h.body.dataset["data-page-access-state"], "allowed");
});

test("a cached page recheck cannot accept an older ROOT after the newer principal", async () => {
  const oldAuth = deferred(); let reads = 0;
  const h = fixture(() => ++reads === 1 ? oldAuth.promise
    : Promise.resolve(response(200, { user: { id: "root-b", role: "ROOT" } })));
  const old = h.window.AegironPageAccess.ready;
  h.hide(); h.show();
  const current = await h.window.AegironPageAccess.ready;
  oldAuth.resolve(response(200, { user: { id: "root-a", role: "ROOT" } }));
  await bounded(old); await flush();
  assert.equal(current.user.id, "root-b");
  assert.deepEqual(h.notifications.filter((event) => event.state === "allowed").map((event) => event.user.id), ["root-b"]);
  assert.deepEqual(h.redirects, []);
});

test("an interrupted Logout cannot start authentication in a departed document", async () => {
  const logout = deferred();
  const h = fixture((url) => url.endsWith("/logout") ? logout.promise
    : Promise.resolve(response(200, { user: { id: "root-a", role: "ROOT" } })));
  await h.window.AegironPageAccess.ready;
  const pending = h.button.click({ preventDefault() {} });
  h.hide();
  const afterHide = h.notifications.length;
  await pending; await flush();
  assert.equal(h.calls.length, 2, "departure must not trigger a fresh authentication request");
  assert.equal(h.notifications.slice(afterHide).some((event) => event.state === "allowed"), false);
  assert.equal(h.body.dataset["data-page-access-state"], "checking");
  assert.deepEqual(h.redirects, []);
});

for (const status of [200, 503]) {
  test(`old Logout response ${status} cannot redirect or replace a newer accepted identity`, async () => {
    const logout = deferred(); let reads = 0;
    const h = fixture((url) => url.endsWith("/logout") ? logout.promise
      : Promise.resolve(response(200, { user: { id: ++reads === 1 ? "root-a" : "root-b", role: "ROOT" } })));
    await h.window.AegironPageAccess.ready;
    const pending = h.button.click({ preventDefault() {} });
    const current = await h.window.AegironPageAccess.recheck();
    logout.resolve(response(status)); await pending; await flush();
    assert.equal(current.user.id, "root-b");
    assert.equal(reads, 2);
    assert.deepEqual(h.redirects, []);
    assert.deepEqual(h.notifications.filter((event) => event.state === "allowed").map((event) => event.user.id), ["root-a", "root-b"]);
  });
}
