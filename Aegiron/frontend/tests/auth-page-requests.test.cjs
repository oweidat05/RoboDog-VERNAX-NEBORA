const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");
const root = join(__dirname, "../assets/js");
const helper = readFileSync(join(root, "shared/auth-request.js"), "utf8");
const deferred = () => { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; };
const response = (status, data) => ({ status, ok: status < 400, json: async () => data });
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

function fixture(page, fetcher) {
  const listeners = new Map(), timers = new Map(), redirects = [], calls = [], elements = new Map();
  let id = 0;
  function element(value = "") {
    return { value, disabled: false, innerHTML: "", textContent: "", style: {}, dataset: {},
      classList: { toggle() {} }, setAttribute() {}, removeAttribute() {},
      addEventListener(name, handler) { this[name] = handler; },
      insertAdjacentElement(_position, child) { this.feedback = child; } };
  }
  const button = element();
  const form = element(); form.querySelector = () => button;
  for (const [key, value] of [["operator-login-form", form], ["operator-username", element("root")],
    ["operator-password", element("SyntheticPassword123!")], ["login-error-message", element()]]) elements.set(key, value);
  const body = { dataset: {}, setAttribute(name, value) { this.dataset[name] = value; } };
  const window = { AbortController, location: { hostname: "127.0.0.1", pathname: "/dashboard.html", search: "?walk=1",
    href: "", replace(value) { redirects.push(value); } },
    setTimeout(fn) { timers.set(++id, fn); return id; }, clearTimeout(key) { timers.delete(key); },
    addEventListener(name, fn) { const set = listeners.get(name) || new Set(); set.add(fn); listeners.set(name, set); },
    removeEventListener(name, fn) { listeners.get(name)?.delete(fn); } };
  const fetch = (url, options) => { calls.push({ url, options }); return fetcher(url, options); };
  window.fetch = fetch;
  const context = vm.createContext({ window, console, fetch, document: { body,
    addEventListener() {}, getElementById: (key) => elements.get(key) || null, createElement: () => element(),
    querySelectorAll: () => [], querySelector(selector) {
      if (selector === ".password-toggle" || selector === ".sidebar-logout-button") return button;
      if (selector === "[data-sidebar-container]") return null;
      return element();
    } } });
  vm.runInContext(helper, context);
  vm.runInContext(readFileSync(join(root, page), "utf8"), context);
  return { context, window, elements, button, calls, redirects, timers,
    expire() { for (const fn of [...timers.values()]) fn(); } };
}

test("login query parameters never fill credentials or automatically sign in", () => {
  const h = fixture("pages/login.js", async () => response(200, { user: {} }));
  assert.equal(h.calls.length, 0);
  assert.equal(h.timers.size, 0);
  assert.equal(h.elements.get("operator-password").value, "SyntheticPassword123!");
  assert.deepEqual(h.redirects, []);
});

test("login ignores a repeated submission while one request is pending", async () => {
  const pending = deferred();
  const h = fixture("pages/login.js", () => pending.promise);
  const submit = h.elements.get("operator-login-form").submit;
  const a = submit({ preventDefault() {} }); const b = submit({ preventDefault() {} });
  assert.equal(h.calls.length, 1);
  pending.resolve(response(400, { error: { message: "Invalid credentials" } }));
  await Promise.all([a, b]);
  assert.equal(h.button.disabled, false);
});

test("login announces errors through an already present region and represents the message as text", async () => {
  const html = readFileSync(join(__dirname, "../index.html"), "utf8");
  const region = html.match(/<[^>]+\bid="login-error-message"[^>]*>/)?.[0] ?? "";
  assert.match(region, /\brole="alert"/);
  assert.match(region, /\baria-atomic="true"/);
  assert.doesNotMatch(region, /\bhidden\b|display:\s*none/);

  let attempt = 0;
  const h = fixture("pages/login.js", async () => {
    if (++attempt === 1) return response(401, { error: { message: "<b>Invalid credentials</b>" } });
    throw new TypeError("Network unavailable");
  });
  const submit = h.elements.get("operator-login-form").submit;
  const banner = h.elements.get("login-error-message");
  await submit({ preventDefault() {} });
  assert.equal(banner.textContent, "<b>Invalid credentials</b>");
  assert.equal(banner.innerHTML, "");
  assert.equal(banner.style.display, undefined);
  await submit({ preventDefault() {} });
  assert.match(banner.textContent, /Sign-in could not be confirmed/);
  assert.equal(h.button.disabled, false);
});

test("a login timeout restores the button and a later explicit attempt can succeed", async () => {
  let request = 0;
  const h = fixture("pages/login.js", () => ++request === 1 ? new Promise(() => {}) : Promise.resolve(response(200, { user: { mustChangePassword: false } })));
  const submit = h.elements.get("operator-login-form").submit;
  const pending = submit({ preventDefault() {} });
  assert.equal(h.timers.size, 1);
  h.expire(); await pending;
  assert.equal(h.button.disabled, false);
  assert.match(h.elements.get("login-error-message").textContent, /not.*confirm|timed out/i);
  await submit({ preventDefault() {} });
  assert.equal(h.window.location.href, "dashboard.html");
  assert.equal(h.calls.length, 2);
});

test("failed logout stays explicit and can be retried instead of claiming revocation", async () => {
  let logouts = 0;
  const h = fixture("components/sidebar.js", (url) => Promise.resolve(url.endsWith("/logout")
    ? response(++logouts === 1 ? 503 : 200, {}) : response(200, { user: { role: "root" } })));
  await h.window.AegironPageAccess.ready;
  await h.button.click({ preventDefault() {} });
  assert.deepEqual(h.redirects, []);
  assert.equal(h.button.disabled, false);
  assert.match(h.button.feedback?.textContent || "", /session.*active|not.*confirm/i);
  await h.button.click({ preventDefault() {} });
  assert.deepEqual(h.redirects, ["index.html"]);
});

test("a timed-out page access check settles denied instead of waiting indefinitely", async () => {
  const h = fixture("components/sidebar.js", () => new Promise(() => {}));
  const pending = h.window.AegironPageAccess.ready;
  assert.equal(h.timers.size, 1);
  h.expire();
  const result = await pending;
  assert.equal(result.allowed, false);
  assert.deepEqual(h.redirects, ["index.html"]);
});

test("a replaced page check cancels the old request and cannot overwrite new access", async () => {
  const first = deferred();
  let requests = 0;
  const h = fixture("components/sidebar.js", () => ++requests === 1 ? first.promise : Promise.resolve(response(200, { user: { role: "root" } })));
  const old = h.window.AegironPageAccess.ready;
  const current = h.window.AegironPageAccess.recheck();
  await current; await flush();
  first.resolve(response(401, {})); await old;
  assert.equal((await current).allowed, true);
  assert.equal(h.calls[0].options.signal?.aborted, true);
  assert.deepEqual(h.redirects, []);
});
