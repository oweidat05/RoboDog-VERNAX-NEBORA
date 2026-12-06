const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");
const root = join(__dirname, "../assets/js");
const reply = (status, data) => ({ status, ok: status < 400, json: async () => data });
const flush = async () => { for (let i = 0; i < 24; i++) await Promise.resolve(); };
function fixture(fetcher) {
  const elements = new Map(), calls = [], timers = new Map(), events = new Map(), redirects = [];
  let timerId = 0;
  for (const id of ["change-password-form", "current-password", "new-password", "confirm-password",
    "change-password-submit", "change-password-submit-label", "change-password-loading",
    "change-password-error", "change-password-success"]) {
    elements.set(id, { value: id === "current-password" ? "CurrentPassword123!" : "ReplacementPassword123!",
      hidden: true, disabled: false, textContent: "", setAttribute() {},
      addEventListener(name, fn) { this[name] = fn; } });
  }
  const window = { AbortController,
    location: { hostname: "127.0.0.1", replace: (url) => redirects.push(url) },
    fetch(url, options) { calls.push({ url, options }); return fetcher(url, options); },
    setTimeout(fn, ms) { const id = ++timerId; timers.set(id, { fn, ms }); return id; },
    clearTimeout(id) { timers.delete(id); },
    addEventListener(name, fn) { const list = events.get(name) || new Set(); list.add(fn); events.set(name, list); },
    removeEventListener(name, fn) { events.get(name)?.delete(fn); },
  };
  const context = vm.createContext({ window, document: { getElementById: (id) => elements.get(id) } });
  vm.runInContext(readFileSync(join(root, "shared/auth-request.js"), "utf8"), context);
  vm.runInContext(readFileSync(join(root, "pages/change-password.js"), "utf8"), context);
  return { elements, calls, redirects, timers,
    submit: () => elements.get("change-password-form").submit({ preventDefault() {} }),
    expire() { for (const item of [...timers.values()]) if (item.ms === 8000) item.fn(); },
    hide() { for (const fn of [...events.get("pagehide") || []]) fn(); } };
}

test("password-change timeout stops loading and blocks an accidental repeated mutation", async () => {
  const h = fixture(() => new Promise(() => {}));
  const request = h.submit();
  await h.submit();
  assert.equal(h.calls.length, 1);
  h.expire(); await request;
  assert.equal(h.elements.get("change-password-loading").hidden, true);
  assert.equal(h.elements.get("change-password-submit").disabled, true);
  assert.match(h.elements.get("change-password-error").textContent, /not.*confirm|could not be confirmed/i);
  await h.submit();
  assert.equal(h.calls.length, 1);
  assert.deepEqual(h.redirects, []);
});

test("accepted password change plus confirmation timeout is not reported as an ordinary failed write", async () => {
  const h = fixture((url) => url.endsWith("/change-password")
    ? Promise.resolve(reply(200, { user: { mustChangePassword: false } }))
    : new Promise(() => {}));
  const request = h.submit(); await flush();
  assert.equal(h.calls.length, 2);
  h.expire(); await request;
  assert.equal(h.elements.get("change-password-submit").disabled, true);
  assert.match(h.elements.get("change-password-error").textContent, /sign in/i);
  await h.submit();
  assert.equal(h.calls.filter(({ options }) => options.method === "POST").length, 1);
});

test("a parsed rate-limit response recovers the form for a later explicit successful attempt", async () => {
  let posts = 0;
  const h = fixture((url) => Promise.resolve(url.endsWith("/change-password") && ++posts === 1
    ? reply(429, { error: { message: "Please wait before trying again." } })
    : reply(200, { user: { mustChangePassword: false } })));
  await h.submit();
  assert.equal(h.elements.get("change-password-submit").disabled, false);
  assert.equal(h.elements.get("change-password-error").textContent, "Please wait before trying again.");
  assert.equal(posts, 1);
  await h.submit();
  assert.equal(posts, 2);
  assert.equal(h.elements.get("change-password-success").hidden, false);
  assert.equal(h.elements.get("change-password-submit").disabled, true);
});

test("navigation cancellation does not retry a password change or claim failure", async () => {
  const h = fixture(() => new Promise(() => {}));
  const request = h.submit(); h.hide(); await request;
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].options.signal.aborted, true);
  assert.equal(h.elements.get("change-password-loading").hidden, true);
  assert.match(h.elements.get("change-password-error").textContent, /not.*confirm|could not be confirmed/i);
});
