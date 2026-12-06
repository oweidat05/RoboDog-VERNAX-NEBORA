const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const sourcePath = join(__dirname, "../assets/js/shared/auth-request.js");
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const reply = (data = {}, status = 200) => ({ ok: status < 400, status, json: async () => data });
function fixture(fetcher) {
  const timers = new Map(), events = new Map(), calls = []; let nextId = 0;
  const window = {
    AbortController,
    fetch(url, options) { calls.push({ url, options }); return fetcher(url, options); },
    setTimeout(fn, ms) { const id = ++nextId; timers.set(id, { fn, ms }); return id; },
    clearTimeout(id) { timers.delete(id); },
    addEventListener(name, fn) { const set = events.get(name) || new Set(); set.add(fn); events.set(name, set); },
    removeEventListener(name, fn) { events.get(name)?.delete(fn); },
  };
  vm.runInNewContext(readFileSync(sourcePath, "utf8"), { window });
  return { api: window.aegironAuthRequest, calls, timers, events,
    expire() { for (const item of [...timers.values()]) item.fn(); },
    hide() { for (const fn of [...events.get("pagehide") || []]) fn(); } };
}

test("auth request keeps credentials, parses JSON and cleans its deadline/listener", async () => {
  const h = fixture(async () => reply({ user: { id: "one" } }));
  const result = await h.api.requestJson("/api/auth/me");
  assert.equal(result.data.user.id, "one");
  assert.equal(h.calls[0].options.credentials, "include");
  assert.equal(h.calls[0].options.cache, "no-store");
  assert.equal(h.timers.size, 0);
  assert.equal(h.events.get("pagehide").size, 0);
});

for (const stage of ["headers", "body"]) {
  test(`auth deadline bounds ${stage}, even if the underlying promise ignores abort`, async () => {
    const pending = deferred();
    const h = fixture(() => stage === "headers" ? pending.promise : Promise.resolve({ ok: true, status: 200, json: () => pending.promise }));
    const request = h.api.requestJson("/api/auth/users", { method: "POST" });
    const failed = assert.rejects(request, (error) => error.code === "REQUEST_TIMEOUT" && error.outcomeUnknown === true);
    for (let i = 0; i < 4; i++) await Promise.resolve();
    assert.equal([...h.timers.values()][0].ms, 8000);
    h.expire(); await failed;
    assert.equal(h.calls[0].options.signal.aborted, true);
    assert.equal(h.calls.length, 1, "writes must not be retried");
    pending.resolve(stage === "headers" ? reply({}) : {});
    assert.equal(h.timers.size, 0);
    assert.equal(h.events.get("pagehide").size, 0);
  });
}

test("page navigation cancels a request and is distinct from a timeout", async () => {
  const h = fixture(() => new Promise(() => {}));
  const pending = h.api.requestJson("/api/auth/me");
  const failed = assert.rejects(pending, (error) => error.name === "AbortError" && error.code === "REQUEST_ABORTED" && !error.outcomeUnknown);
  h.hide(); await failed;
  assert.equal(h.timers.size, 0);
});

test("caller cancellation cleans up, and a canceled request is never sent", async () => {
  const h = fixture(() => new Promise(() => {}));
  const controller = new AbortController(); controller.abort();
  await assert.rejects(h.api.requestJson("/api/auth/me", { signal: controller.signal }), (error) => error.code === "REQUEST_ABORTED");
  assert.equal(h.calls.length, 0);
});

test("network and malformed write responses are unconfirmed, while a parsed 409 remains a known response", async () => {
  for (const fetcher of [async () => { throw new TypeError("network"); },
    async () => ({ ok: true, status: 201, json: async () => { throw new SyntaxError("bad JSON"); } })]) {
    const h = fixture(fetcher);
    await assert.rejects(h.api.requestJson("/api/auth/users", { method: "POST" }), (error) => error.outcomeUnknown === true);
    assert.equal(h.calls.length, 1); assert.equal(h.timers.size, 0);
  }
  const h = fixture(async () => reply({ error: { message: "Taken" } }, 409));
  assert.equal((await h.api.requestJson("/api/auth/users", { method: "POST" })).response.status, 409);
});

test("a completed deadline cannot expire a later request", async () => {
  const h = fixture(async () => reply({}));
  await h.api.requestJson("/first");
  await h.api.requestJson("/second");
  assert.equal(h.timers.size, 0);
  assert.equal(h.calls.every(({ options }) => !options.signal.aborted), true);
});
