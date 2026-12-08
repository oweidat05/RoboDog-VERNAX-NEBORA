const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const source = readFileSync(join(__dirname, "../assets/js/pages/user-management.js"), "utf8");
const ROOT_A = { id: "root-a", role: "ROOT" };
const ROOT_B = { id: "root-b", role: "ROOT" };
const TARGET = { id: "target-admin", username: "synthetic_admin", role: "ADMIN", isActive: true, mustChangePassword: true };
const MARKER = "SYNTHETIC-DQ009-CREDENTIAL";

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

async function flush() {
  for (let i = 0; i < 30; i++) await Promise.resolve();
}

function result(data, status = 200) {
  return { response: { ok: status >= 200 && status < 300, status, statusText: "" }, data };
}

function fixture() {
  const nodes = new Map();
  const documentEvents = new Map();
  const windowEvents = new Map();
  const calls = [];
  let responder = async () => result({ users: [] });
  let clipboard = async () => {};
  let fallbacks = 0;
  const selected = [];
  const document = {
    activeElement: null,
    addEventListener(name, fn) { const set = documentEvents.get(name) || new Set(); set.add(fn); documentEvents.set(name, set); },
    getElementById(id) { return nodes.get(id) || null; },
    querySelector(selector) { return this.body.querySelector(selector); },
    querySelectorAll(selector) { return this.body.querySelectorAll(selector); },
    createElement(tag) { return element(tag); },
    createRange() { return { selectNodeContents(node) { selected.push(node.textContent); } }; },
    execCommand() { fallbacks++; return true; },
  };
  function simpleMatch(node, selector) {
    if (selector.startsWith("#")) return node.id === selector.slice(1);
    if (selector === ":disabled") return node.disabled;
    if (selector === "[hidden]") return node.hidden;
    if (selector === "[inert]") return node.inert;
    if (selector === '[role="dialog"]') return node.attributes.role === "dialog";
    if (selector === "[tabindex]") return node.attributes.tabindex !== undefined;
    if (selector === "a[href]") return node.tagName === "a" && node.attributes.href !== undefined;
    if (selector.startsWith("[")) return node.attributes[selector.slice(1, -1)] !== undefined;
    if (selector.startsWith(".")) return node.classList.contains(selector.slice(1));
    return node.tagName === selector;
  }
  function matches(node, selector) {
    return selector.split(",").some((part) => {
      const bits = part.trim().split(/\s+/);
      if (!simpleMatch(node, bits.at(-1))) return false;
      if (bits.length === 1) return true;
      return !!node.parentElement?.closest(bits.slice(0, -1).join(" "));
    });
  }
  function element(tagName, id, parent, attrs = {}) {
    const classes = new Set();
    const events = new Map();
    let ownText = "";
    let html = "";
    const node = {
      tagName, id: id || "", children: [], parentElement: parent || null,
      attributes: { ...attrs }, dataset: {}, hidden: false, inert: false, disabled: false,
      value: "", isConnected: true, tabIndex: ["button", "input", "select"].includes(tagName) ? 0 : -1,
      classList: {
        add(value) { classes.add(value); }, remove(value) { classes.delete(value); },
        contains(value) { return classes.has(value); },
        toggle(value, force) { const added = force === undefined ? !classes.has(value) : force; if (added) classes.add(value); else classes.delete(value); return added; },
      },
      addEventListener(name, fn) { const set = events.get(name) || new Set(); set.add(fn); events.set(name, set); },
      click() { for (const fn of events.get("click") || []) fn({ target: node, preventDefault() {} }); },
      setAttribute(name, value) { this.attributes[name] = String(value); },
      removeAttribute(name) { delete this.attributes[name]; },
      getAttribute(name) { return this.attributes[name] ?? null; },
      querySelectorAll(selector) {
        const found = [];
        function visit(branch) { for (const child of branch.children) { if (matches(child, selector)) found.push(child); visit(child); } }
        visit(this); return found;
      },
      querySelector(selector) { return this.querySelectorAll(selector)[0] || null; },
      closest(selector) { for (let branch = this; branch; branch = branch.parentElement) if (matches(branch, selector)) return branch; return null; },
      contains(other) { for (let branch = other; branch; branch = branch.parentElement) if (branch === this) return true; return false; },
      matches(selector) { return matches(this, selector); },
      focus() { document.activeElement = this; },
      blur() { if (document.activeElement === this) document.activeElement = document.body; },
      getClientRects() { return this.closest("[hidden], [inert]") ? [] : [{}]; },
      appendChild(child) { child.parentElement = this; this.children.push(child); return child; },
      remove() { this.isConnected = false; if (this.parentElement) this.parentElement.children = this.parentElement.children.filter((child) => child !== this); },
      replaceChildren(...children) { for (const child of this.children) child.isConnected = false; this.children = []; ownText = ""; html = ""; for (const child of children) this.appendChild(child); },
      reset() { for (const input of this.querySelectorAll("input, select")) input.value = ""; },
      get textContent() { return ownText + this.children.map((child) => child.textContent).join(""); },
      set textContent(value) { ownText = String(value); html = ""; this.children = []; },
      get innerHTML() { return html; },
      set innerHTML(value) { html = String(value); ownText = html; this.children = []; },
    };
    if (id) nodes.set(id, node);
    if (parent) parent.children.push(node);
    return node;
  }
  document.body = element("body", "body");
  const layout = element("div", "layout", document.body);
  const main = element("main", "main", layout);
  element("h1", "heading", main).tabIndex = -1;
  element("button", "open-create-user-button", main);
  element("button", "refresh-users-button", main);
  element("span", "users-count-badge", main);
  element("p", "user-management-feedback", main);
  const scroll = element("div", "users-scroll", main); scroll.classList.add("users-table-scroll");
  const table = element("tbody", "users-table-body", scroll);
  const create = element("section", "create-user-modal", main, { "aria-hidden": "true" }); create.hidden = true;
  element("div", "create-backdrop", create, { "data-create-user-dismiss": "" });
  const createDialog = element("div", "create-dialog", create, { role: "dialog", tabindex: "-1" });
  element("button", "create-close", createDialog, { "data-create-user-close": "" });
  const formView = element("div", "create-user-form-view", createDialog);
  const form = element("form", "create-user-form", formView);
  element("p", "create-user-error", form);
  const fields = element("fieldset", "create-fields", form, { "data-create-user-fields": "" });
  element("input", "create-user-username", fields);
  element("input", "create-user-display-name", fields);
  element("input", "create-user-email", fields);
  element("select", "create-user-role", fields);
  element("button", "create-cancel", form, { "data-create-user-cancel": "" });
  element("button", "create-user-submit-button", form);
  const success = element("section", "create-user-success-view", createDialog); success.hidden = true;
  element("dd", "created-user-username", success);
  element("dd", "created-user-role", success);
  element("code", "created-user-temporary-password", success);
  element("button", "create-success-close", success, { "data-create-user-success-close": "" });
  const reset = element("section", "reset-password-modal", main, { "aria-hidden": "true" }); reset.hidden = true;
  element("div", "reset-backdrop", reset, { "data-reset-password-dismiss": "" });
  const resetDialog = element("div", "reset-dialog", reset, { role: "dialog", tabindex: "-1" });
  element("button", "reset-close", resetDialog, { "data-reset-password-close": "" });
  element("dd", "reset-user-username", resetDialog);
  element("code", "reset-user-temporary-password", resetDialog);
  element("button", "reset-password-copy-button", resetDialog);
  element("p", "reset-password-copy-feedback", resetDialog);
  const row = element("tr", "target-row", table);
  const resetTrigger = element("button", "target-reset", row, { "data-user-reset-action": "" });
  resetTrigger.dataset.userId = TARGET.id;
  const status = element("button", "target-status", row, { "data-user-status-action": "" });
  status.dataset.userId = TARGET.id; status.dataset.userActive = "true";
  const deleteTrigger = element("button", "target-delete", row, { "data-user-delete-action": "" });
  deleteTrigger.dataset.userId = TARGET.id; deleteTrigger.dataset.userRole = "admin";
  element("span", "target-state", row, { "data-user-status": "" });
  const window = {
    location: { hostname: "127.0.0.1", replace() {} }, AbortController,
    AegironPageAccess: { ready: Promise.resolve({ allowed: true, user: ROOT_A }) },
    addEventListener(name, fn) { const set = windowEvents.get(name) || new Set(); set.add(fn); windowEvents.set(name, set); },
    confirm() { return true; },
    getSelection() { return { removeAllRanges() {}, addRange() {} }; },
    aegironAuthRequest: {
      requestJson(url, options) { calls.push({ url, options }); return responder(url, options); },
      errorMessage(data, fallback) { return data?.error?.message || fallback; },
    },
  };
  const context = vm.createContext({
    console, document, window, AbortController,
    navigator: { clipboard: { writeText(text) { return clipboard(text); } } },
    MutationObserver: class { observe() {} disconnect() {} },
    getComputedStyle() { return { visibility: "visible" }; },
  });
  vm.runInContext(source, context);
  return {
    nodes, context, calls, table, resetTrigger, status, deleteTrigger,
    node(id) { return nodes.get(id); },
    run(code) { return vm.runInContext(code, context); },
    respond(handler) { responder = handler; },
    clipboard(handler) { clipboard = handler; },
    get fallbacks() { return fallbacks; },
    async initialize() { for (const fn of documentEvents.get("DOMContentLoaded") || []) await fn(); },
    access(state, user = null) { for (const fn of documentEvents.get("aegiron:page-access") || []) fn({ detail: { state, user } }); },
    hide() { for (const fn of windowEvents.get("pagehide") || []) fn({ persisted: true }); },
    show() { for (const fn of windowEvents.get("pageshow") || []) fn({ persisted: true }); },
    escape() { for (const fn of documentEvents.get("keydown") || []) fn({ key: "Escape", preventDefault() {} }); },
    success(kind) {
      context.syntheticUser = TARGET; context.syntheticMarker = MARKER;
      if (kind === "create") {
        nodes.get("open-create-user-button").click();
        context.showCreateUserSuccess(create, form, TARGET, MARKER);
      } else context.showResetPasswordSuccess(TARGET, MARKER, resetTrigger);
    },
    create() {
      nodes.get("open-create-user-button").click();
      nodes.get("create-user-username").value = "synthetic_new";
      nodes.get("create-user-display-name").value = "Synthetic New";
      nodes.get("create-user-role").value = "ADMIN";
      return context.handleCreateUserSubmit({ preventDefault() {} }, "127.0.0.1", create, form);
    },
    document,
  };
}

function assertCleared(h) {
  assert.equal(h.node("created-user-temporary-password").textContent, "");
  assert.equal(h.node("reset-user-temporary-password").textContent, "");
  for (const id of ["create-user-modal", "reset-password-modal"]) {
    assert.equal(h.node(id).hidden, true, id);
    assert.equal(h.node(id).getAttribute("aria-hidden"), "true", id);
  }
  assert.equal(h.run("userDialogs.length"), 0);
  assert.equal(h.document.body.classList.contains("modal-open"), false);
  for (const node of h.nodes.values()) assert.equal(node.inert, false, node.id);
}

test("DELETE coalesces pending actions and cannot repeat an uncertain result", async () => {
  const h = fixture(); await h.initialize();
  const pending = deferred();
  h.respond((_url, options) => options.method === "DELETE" ? pending.promise : Promise.resolve(result({ users: [] })));
  const operation = h.context.deleteUser("127.0.0.1", h.deleteTrigger);
  await h.context.deleteUser("127.0.0.1", h.deleteTrigger);
  assert.equal(h.calls.filter((call) => call.options.method === "DELETE").length, 1);
  pending.reject(Object.assign(new Error("synthetic timeout"), { outcomeUnknown: true }));
  await operation; await h.context.deleteUser("127.0.0.1", h.deleteTrigger);
  assert.equal(h.calls.filter((call) => call.options.method === "DELETE").length, 1);
  assert.equal(h.deleteTrigger.disabled, true);
  assert.match(h.node("user-management-feedback").textContent, /not be confirmed/);
});

test("DELETE pagehide aborts and its late success cannot restore prior ROOT feedback", async () => {
  const h = fixture(); await h.initialize();
  const pending = deferred();
  h.respond((_url, options) => options.method === "DELETE" ? pending.promise : Promise.resolve(result({ users: [] })));
  const operation = h.context.deleteUser("127.0.0.1", h.deleteTrigger);
  const request = h.calls.find((call) => call.options.method === "DELETE");
  h.hide(); assert.equal(request.options.signal.aborted, true);
  h.access("allowed", ROOT_B);
  pending.resolve(result({ message: "Prior ROOT deletion succeeded" })); await operation;
  assert.equal(h.node("user-management-feedback").textContent, "");
  assert.equal(h.run("authenticatedRootUserId"), ROOT_B.id);
});

test("DELETE rejects ROOT targets and self targets before issuing a request", async () => {
  const h = fixture(); await h.initialize();
  h.deleteTrigger.dataset.userRole = "root";
  await h.context.deleteUser("127.0.0.1", h.deleteTrigger);
  h.deleteTrigger.dataset.userRole = "admin"; h.deleteTrigger.dataset.userId = ROOT_A.id;
  await h.context.deleteUser("127.0.0.1", h.deleteTrigger);
  assert.equal(h.calls.filter((call) => call.options.method === "DELETE").length, 0);
});

test("DELETE successful responses require confirmation and never promise erasure of review history", async () => {
  const h = fixture(); await h.initialize();
  h.respond((_url, options) => Promise.resolve(options.method === "DELETE" ? result({ message: "Deleted" }) : result({ users: [] })));
  await h.context.deleteUser("127.0.0.1", h.deleteTrigger);
  assert.equal(h.node("target-row").isConnected, false);
  assert.match(h.node("user-management-feedback").textContent, /Historical records are retained/);
});

test("DELETE malformed 2xx remains unconfirmed and preserves the row", async () => {
  const h = fixture(); await h.initialize();
  h.respond((_url, options) => Promise.resolve(options.method === "DELETE" ? result({}) : result({ users: [] })));
  await h.context.deleteUser("127.0.0.1", h.deleteTrigger);
  assert.equal(h.node("target-row").isConnected, true);
  assert.equal(h.run("uncertainUserWrites.has('target-admin')"), true);
  await h.context.deleteUser("127.0.0.1", h.deleteTrigger);
  assert.equal(h.calls.filter((call) => call.options.method === "DELETE").length, 1);
});

for (const kind of ["create", "reset"]) {
  test(`${kind} temporary credentials are scrubbed synchronously on pagehide`, async () => {
    const h = fixture(); await h.initialize(); h.success(kind);
    assert.ok(h.node(`${kind === "create" ? "created" : "reset"}-user-temporary-password`).textContent);
    h.hide(); assertCleared(h);
  });

  test(`${kind} temporary credentials disappear when session validation begins`, async () => {
    const h = fixture(); await h.initialize(); h.success(kind);
    h.access("checking"); assertCleared(h);
  });

  test(`${kind} normal Escape clears credential content and restores the trigger`, async () => {
    const h = fixture(); await h.initialize(); h.success(kind); h.escape();
    assertCleared(h);
    assert.equal(h.document.activeElement, h.node(kind === "create" ? "open-create-user-button" : "target-reset"));
  });
}

test("accepted ROOT B replaces the retained ROOT A self-action identity", async () => {
  const h = fixture(); await h.initialize();
  assert.equal(h.run("authenticatedRootUserId"), ROOT_A.id);
  h.access("checking"); h.access("allowed", ROOT_B); await flush();
  assert.equal(h.run("authenticatedRootUserId"), ROOT_B.id);
});

test("denied access removes retained identity, user rows and credentials", async () => {
  const h = fixture(); await h.initialize(); h.success("reset");
  h.table.innerHTML = "Private ROOT A user rows";
  h.access("denied");
  assertCleared(h);
  assert.equal(h.run("authenticatedRootUserId"), "");
  assert.ok(!h.table.textContent.includes("Private ROOT A"));
});

test("late Create response cannot revive a credential after departure", async () => {
  const h = fixture(); await h.initialize();
  const pending = deferred(); h.respond(() => pending.promise);
  const operation = h.create(); await flush(); h.hide();
  pending.resolve(result({ user: TARGET, temporaryPassword: MARKER }, 201));
  await operation; await flush(); assertCleared(h);
});

test("late Reset response cannot revive a credential after a new authentication check", async () => {
  const h = fixture(); await h.initialize();
  const pending = deferred(); h.respond(() => pending.promise);
  const operation = h.context.handleResetPassword("127.0.0.1", h.resetTrigger);
  await flush(); h.access("checking"); h.access("allowed", ROOT_B);
  pending.resolve(result({ user: TARGET, temporaryPassword: MARKER }));
  await operation; await flush(); assertCleared(h);
});

test("a pre-departure user-list response cannot repaint private rows", async () => {
  const h = fixture(); await h.initialize();
  const pending = deferred(); h.respond(() => pending.promise);
  const operation = h.context.loadUsersList("127.0.0.1");
  h.hide();
  pending.resolve(result({ users: [{ ...TARGET, displayName: "Private prior account row" }] }));
  await operation;
  assert.ok(!h.table.textContent.includes("Private prior account row"));
});

test("clipboard completion after departure cannot recreate feedback or run fallback copy", async () => {
  const h = fixture(); await h.initialize(); h.success("reset");
  const pending = deferred(); h.clipboard(() => pending.promise);
  const operation = h.context.copyResetPassword();
  h.hide(); pending.reject(new Error("synthetic clipboard unavailable"));
  await operation;
  assertCleared(h);
  assert.equal(h.node("reset-password-copy-feedback").textContent, "");
  assert.equal(h.fallbacks, 0);
});

test("same ROOT returning never automatically reopens a completed credential dialog", async () => {
  const h = fixture(); await h.initialize(); h.success("create");
  h.hide(); h.access("checking"); h.access("allowed", ROOT_A); h.show(); await flush();
  assertCleared(h);
  assert.equal(h.run("authenticatedRootUserId"), ROOT_A.id);
  h.node("open-create-user-button").click();
  assert.equal(h.node("create-user-modal").hidden, false);
  assert.equal(h.node("created-user-temporary-password").textContent, "");
});

test("Create releases the response credential before waiting on a users refresh", async () => {
  const h = fixture(); await h.initialize();
  const pendingList = deferred();
  const payload = { user: TARGET, temporaryPassword: MARKER };
  h.respond((_url, options) => options.method === "POST"
    ? Promise.resolve(result(payload, 201)) : pendingList.promise);
  const operation = h.create(); await flush();
  assert.ok(!payload.temporaryPassword, "the server response must not keep an unnecessary credential copy across another await");
  h.hide();
  pendingList.resolve(result({ users: [] }));
  await operation; assertCleared(h);
});

test("an interrupted Create cannot be silently reposted after same-account restoration", async () => {
  const h = fixture(); await h.initialize();
  const pending = deferred();
  h.respond((_url, options) => options.method === "POST" ? pending.promise : Promise.resolve(result({ users: [] })));
  const operation = h.create(); await flush(); h.hide();
  h.access("checking"); h.access("allowed", ROOT_A); await flush();
  pending.resolve(result({ user: TARGET, temporaryPassword: MARKER }, 201)); await operation;
  const before = h.calls.filter((call) => call.options.method === "POST").length;
  await h.create();
  assert.equal(h.calls.filter((call) => call.options.method === "POST").length, before);
  assert.equal(h.node("created-user-temporary-password").textContent, "");
});

test("an interrupted Reset cannot be silently repeated after same-account restoration", async () => {
  const h = fixture(); await h.initialize();
  const pending = deferred();
  h.respond((_url, options) => options.method === "POST" ? pending.promise : Promise.resolve(result({ users: [] })));
  const operation = h.context.handleResetPassword("127.0.0.1", h.resetTrigger);
  await flush(); h.hide(); h.access("checking"); h.access("allowed", ROOT_A); await flush();
  pending.resolve(result({ user: TARGET, temporaryPassword: MARKER })); await operation;
  const before = h.calls.filter((call) => call.options.method === "POST").length;
  await h.context.handleResetPassword("127.0.0.1", h.resetTrigger);
  assert.equal(h.calls.filter((call) => call.options.method === "POST").length, before);
  assertCleared(h);
});

test("a stale status success cannot restore feedback or account state for another identity", async () => {
  const h = fixture(); await h.initialize();
  const pending = deferred();
  h.respond((_url, options) => options.method === "PATCH" ? pending.promise : Promise.resolve(result({ users: [] })));
  const operation = h.context.updateUserStatus("127.0.0.1", h.status, false);
  await flush(); h.access("checking"); h.access("allowed", ROOT_B); await flush();
  pending.resolve(result({ user: { ...TARGET, isActive: false }, message: "Prior ROOT operation completed" }));
  await operation;
  assert.ok(!h.node("user-management-feedback").textContent.includes("Prior ROOT"));
  assert.equal(h.run("authenticatedRootUserId"), ROOT_B.id);
});

test("closing Reset while clipboard permission is pending prevents old fallback and feedback", async () => {
  const h = fixture(); await h.initialize(); h.success("reset");
  const pending = deferred(); h.clipboard(() => pending.promise);
  const operation = h.context.copyResetPassword();
  h.escape(); pending.reject(new Error("synthetic clipboard failure")); await operation;
  assertCleared(h);
  assert.equal(h.node("reset-password-copy-feedback").textContent, "");
  assert.equal(h.fallbacks, 0);
});

function deferredRecheck(h) {
  const pending = deferred();
  const access = h.context.window.AegironPageAccess;
  access.recheck = () => {
    access.ready = pending.promise;
    h.access("checking");
    void pending.promise.then((result) => {
      if (access.ready === pending.promise) h.access(result.allowed ? "allowed" : "denied", result.user);
    });
    return pending.promise;
  };
  return pending;
}

test("a definite Reset denial remains useful after the same ROOT revalidates without becoming an uncertain write", async () => {
  const h = fixture(); await h.initialize();
  const check = deferredRecheck(h);
  h.respond((_url, options) => Promise.resolve(options.method === "POST"
    ? result({ error: { message: "This reset is not permitted." } }, 403) : result({ users: [] })));
  await h.context.handleResetPassword("127.0.0.1", h.resetTrigger);
  assert.equal(h.run("uncertainUserWrites.has('target-admin')"), false);
  assert.equal(h.node("user-management-feedback").textContent, "");
  check.resolve({ allowed: true, user: ROOT_A }); await flush();
  assert.equal(h.node("user-management-feedback").textContent, "This reset is not permitted.");
  assertCleared(h);
});

test("a denied status action cannot replay the previous ROOT feedback to a different ROOT", async () => {
  const h = fixture(); await h.initialize();
  const check = deferredRecheck(h);
  h.respond((_url, options) => Promise.resolve(options.method === "PATCH"
    ? result({ error: { message: "Prior ROOT action denied." } }, 403) : result({ users: [] })));
  await h.context.updateUserStatus("127.0.0.1", h.status, false);
  assert.equal(h.run("uncertainUserWrites.has('target-admin')"), false);
  check.resolve({ allowed: true, user: ROOT_B }); await flush();
  assert.equal(h.run("authenticatedRootUserId"), ROOT_B.id);
  assert.equal(h.node("user-management-feedback").textContent, "");
});

test("an outdated creation-denial recheck cannot restore feedback after a newer accepted check", async () => {
  const h = fixture(); await h.initialize();
  const check = deferredRecheck(h);
  h.respond((_url, options) => Promise.resolve(options.method === "POST"
    ? result({ error: { message: "Obsolete create denial." } }, 403) : result({ users: [] })));
  await h.create();
  assert.equal(h.run("uncertainUsernames.has('synthetic_new')"), false);
  h.context.window.AegironPageAccess.ready = Promise.resolve({ allowed: true, user: ROOT_A });
  h.access("checking"); h.access("allowed", ROOT_A);
  check.resolve({ allowed: true, user: ROOT_A }); await flush();
  assert.equal(h.node("user-management-feedback").textContent, "");
  assert.equal(h.node("create-user-modal").hidden, true);
});
