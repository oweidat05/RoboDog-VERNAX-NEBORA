const assert = require("node:assert/strict");
const { test } = require("node:test");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");
const source = readFileSync(join(__dirname, "../assets/js/components/component-loader.js"), "utf8");
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
class Element {
  constructor(tag = "div") { this.tag = tag; this.dataset = {}; this.attributes = {}; this.children = []; this.events = []; this.listeners = {}; }
  setAttribute(name, value) { this.attributes[name] = value; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  set innerHTML(value) { this.markup = value; this.children = []; }
  addEventListener(name, callback) { this.listeners[name] = callback; }
  dispatchEvent(event) { this.events.push(event); }
  querySelector(selector) { return selector === "button" ? this.children.find((node) => node.tag === "button") : null; }
  contains(element) { return this === element || this.children.some((child) => child.contains(element)); }
  focus() { this.focused = true; Element.activeElement = this; }
}
function fixture(fetch) {
  Element.activeElement = null;
  const timers = new Map(), calls = []; let id = 0;
  const containers = ["sidebar", "system-meta"].map((name) => Object.assign(new Element(), { dataset: { componentSrc: `${name}.html`, componentName: name } }));
  const context = { document: { get activeElement() { return Element.activeElement; }, querySelectorAll: () => containers, createElement: (tag) => new Element(tag) }, AbortController,
    CustomEvent: class { constructor(type, options) { this.type = type; Object.assign(this, options); } }, console: { error() {} },
    fetch: (url, options) => { calls.push(url); return fetch(url, options); },
    window: { setTimeout(fn) { timers.set(++id, fn); return id; }, clearTimeout(key) { timers.delete(key); } } };
  vm.runInNewContext(source, context);
  return { containers, calls, timers };
}
const ok = { ok: true, text: async () => "<nav>Loaded</nav>" };
test("component failure is visible while unrelated components load; retry emits one successful event", async () => {
  let failed = true;
  const h = fixture(async (url) => url === "sidebar.html" && failed ? { ok: false, status: 503 } : ok);
  await flush();
  const [sidebar, meta] = h.containers;
  assert.equal(sidebar.dataset.componentState, "error");
  assert.equal(sidebar.children[0].attributes.role, "alert");
  assert.equal(sidebar.events.length, 0); assert.equal(meta.events.length, 1);
  const retry = sidebar.children[0].querySelector("button");
  assert.equal(retry.attributes["aria-label"], "Retry loading navigation");
  failed = false; retry.focus(); retry.listeners.click(); retry.listeners.click(); await flush();
  assert.equal(h.calls.filter((url) => url === "sidebar.html").length, 2);
  assert.equal(sidebar.dataset.componentState, "ready"); assert.equal(sidebar.attributes["aria-busy"], "false");
  assert.equal(sidebar.events.length, 1); assert.equal(sidebar.events[0].detail.name, "sidebar");
  assert.equal(sidebar.focused, true); assert.equal(h.timers.size, 0);
});
test("component timeout covers reading markup and permits a later retry", async () => {
  let first = true;
  const h = fixture(async (_url, { signal }) => first
    ? { ok: true, text: () => new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(Object.assign(Error("aborted"), { name: "AbortError" })))) }
    : ok);
  await flush();
  assert.equal(h.containers[0].attributes["aria-busy"], "true");
  for (const callback of [...h.timers.values()]) callback(); await flush();
  assert.equal(h.containers[0].dataset.componentState, "error"); assert.equal(h.timers.size, 0);
  first = false; h.containers[0].children[0].querySelector("button").listeners.click(); await flush();
  assert.equal(h.containers[0].dataset.componentState, "ready");
});
test("empty HTML and network errors produce recovery controls without loaded events", async () => {
  const h = fixture(async (url) => { if (url === "sidebar.html") throw new TypeError("offline"); return { ok: true, text: async () => "  " }; });
  await flush();
  for (const node of h.containers) {
    assert.equal(node.dataset.componentState, "error"); assert.equal(node.events.length, 0);
    assert.ok(node.children[0].querySelector("button"));
  }
});

for (const successful of [true, false]) {
  test(`slow component retry ${successful ? "success" : "failure"} preserves focus moved to another control`, async () => {
    let finish, retrying = false;
    const h = fixture(async () => retrying ? new Promise((resolve) => { finish = resolve; }) : { ok: false, status: 503 });
    await flush(); retrying = true;
    const retry = h.containers[0].children[0].querySelector("button");
    retry.focus(); retry.listeners.click(); await flush();
    const elsewhere = new Element("select"); elsewhere.focus();
    finish(successful ? ok : { ok: false, status: 503 }); await flush();
    assert.equal(Element.activeElement, elsewhere);
    assert.equal(h.containers[0].dataset.componentState, successful ? "ready" : "error");
  });
}
