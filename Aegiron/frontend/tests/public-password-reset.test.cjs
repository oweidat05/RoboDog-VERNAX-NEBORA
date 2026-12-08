const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");
const root = join(__dirname, "..");
const deferred = () => { let resolve; const promise = new Promise((done) => { resolve = done; }); return { promise, resolve }; };
const result = (data, status = 200) => ({ ok: status < 400, status, json: async () => data });
const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };

function fixture(kind, fetcher) {
  const events = new Map(), timers = new Map(), elements = new Map(), calls = [], redirects = [];
  let timerId = 0;
  function element(id) {
    const node = { value: "", hidden: true, disabled: false, textContent: "", setAttribute() {},
      addEventListener(event, handler) { this[event] = handler; } };
    elements.set(id, node); return node;
  }
  const form = element(`${kind}-password-form`);
  const fields = kind === "forgot" ? ["account-email"] : ["new-password", "confirm-password"];
  for (const id of [...fields, `${kind}-password-submit`, `${kind}-password-submit-label`, `${kind}-password-loading`, `${kind}-password-error`, `${kind}-password-success`]) element(id);
  if (kind === "forgot") elements.get("account-email").value = "synthetic@example.invalid";
  else for (const field of fields) elements.get(field).value = "SyntheticPassword123!";
  const window = { AbortController, location: { hostname: "127.0.0.1", search: "?token=synthetic-token&walk=1", replace(href) { redirects.push(href); } },
    addEventListener(event, handler) { const set = events.get(event) || new Set(); set.add(handler); events.set(event, set); },
    removeEventListener(event, handler) { events.get(event)?.delete(handler); },
    setTimeout(handler) { timers.set(++timerId, handler); return timerId; }, clearTimeout(id) { timers.delete(id); },
    fetch(url, options) { calls.push({ url, options }); return fetcher(url, options); } };
  const context = vm.createContext({ window, URLSearchParams, document: { getElementById: (id) => elements.get(id) } });
  vm.runInContext(readFileSync(join(root, "assets/js/shared/auth-request.js"), "utf8"), context);
  vm.runInContext(readFileSync(join(root, `assets/js/pages/${kind}-password.js`), "utf8"), context);
  return { calls, elements, timers, redirects, window,
    submit: () => form.submit({ preventDefault() {} }),
    dispatch(event) { for (const handler of [...events.get(event) || []]) handler({ persisted: true }); },
    expire() { for (const handler of [...timers.values()]) handler(); } };
}

for (const kind of ["forgot", "reset"]) {
  const valid = kind === "forgot" ? { message: "Generic reset message" } : { message: "Password updated", user: { id: "synthetic-user" } };
  test(`${kind} public requests omit credentials and coalesce pending submissions`, async () => {
    const pending = deferred(); const h = fixture(kind, () => pending.promise);
    assert.equal(h.calls.length, 0, "query parameters must not trigger writes");
    const first = h.submit(); const repeated = h.submit();
    assert.equal(h.calls.length, 1);
    assert.equal(h.calls[0].options.credentials, "omit");
    assert.equal(h.calls[0].options.method, "POST");
    pending.resolve(result(valid)); await Promise.all([first, repeated]);
    assert.equal(h.elements.get(`${kind}-password-success`).textContent, valid.message);
  });
  test(`${kind} rejects invalid JSON and incomplete successful envelopes without retry`, async (t) => {
    for (const response of [result({}), result({ message: 1 }),
      kind === "reset" ? result({ message: "Updated" }) : result(null),
      { ok: true, status: 200, json: async () => { throw new Error("synthetic JSON failure"); } }]) {
      await t.test("invalid envelope", async () => {
        const h = fixture(kind, async () => response); await h.submit(); await h.submit();
        assert.equal(h.elements.get(`${kind}-password-success`).hidden, true);
        assert.match(h.elements.get(`${kind}-password-error`).textContent, /not be confirmed/);
        assert.equal(h.calls.length, 1);
        assert.equal(h.redirects.length, 0);
      });
    }
  });
  test(`${kind} keeps a body timeout unconfirmed and never auto-retries`, async () => {
    const h = fixture(kind, async () => ({ ok: true, status: 200, json: () => new Promise(() => {}) }));
    const operation = h.submit(); await flush(); h.expire(); await operation;
    assert.equal(h.calls[0].options.signal.aborted, true);
    assert.match(h.elements.get(`${kind}-password-error`).textContent, /not be confirmed/);
    await h.submit(); assert.equal(h.calls.length, 1);
  });
  test(`${kind} pagehide clears inputs and feedback and ignores a late result after BFCache`, async () => {
    const pending = deferred(); const h = fixture(kind, () => pending.promise);
    const operation = h.submit(); h.dispatch("pagehide");
    for (const field of kind === "forgot" ? ["account-email"] : ["new-password", "confirm-password"]) assert.equal(h.elements.get(field).value, "");
    assert.equal(h.elements.get(`${kind}-password-error`).textContent, "");
    assert.equal(h.elements.get(`${kind}-password-success`).textContent, "");
    h.dispatch("pageshow"); pending.resolve(result(valid)); await operation; h.expire(); await h.submit();
    assert.equal(h.calls.length, 1); assert.equal(h.redirects.length, 0);
    assert.equal(h.elements.get(`${kind}-password-success`).textContent, "");
  });
  test(`${kind} HTML loads the shared timeout helper before its public page controller`, () => {
    const html = readFileSync(join(root, `${kind}-password.html`), "utf8");
    assert.equal(html.split("assets/js/shared/auth-request.js").length - 1, 1);
    assert.ok(html.indexOf("assets/js/shared/auth-request.js") < html.indexOf(`assets/js/pages/${kind}-password.js`));
    assert.doesNotMatch(html, /components\/sidebar.js/);
  });
}
test("a successful reset redirect is cancelled on pagehide and cannot replay on BFCache", async () => {
  const h = fixture("reset", async () => result({ message: "Updated", user: { id: "synthetic-user" } }));
  await h.submit(); assert.equal(h.timers.size, 1);
  h.dispatch("pagehide"); h.dispatch("pageshow"); h.expire();
  assert.deepEqual(h.redirects, []); assert.equal(h.calls.length, 1);
});
