const installAuthRequest = require("./support/auth-request.cjs");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const sidebarSource = readFileSync(
  join(__dirname, "../assets/js/components/sidebar.js"),
  "utf8",
);

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function response(status, body = {}) {
  return {
    status,
    ok: status >= 200 && status < 300,
    async json() {
      return body;
    },
  };
}

async function flush() {
  for (let index = 0; index < 12; index++) await Promise.resolve();
}

function setup({ authorizationEndpoint, pathname = "/dashboard.html" } = {}) {
  const requests = [];
  const redirects = [];
  const listeners = new Map();
  const visibilityChanges = [];
  let rootElements = [];
  const body = {
    dataset: authorizationEndpoint
      ? { pageAccessEndpoint: authorizationEndpoint }
      : {},
    setAttribute(name, value) {
      const key = name
        .replace(/^data-/, "")
        .replace(/-([a-z])/g, (_match, letter) => letter.toUpperCase());
      this.dataset[key] = value;
    },
  };
  const sidebarContainer = { querySelectorAll: () => [] };
  const context = vm.createContext({
    console,
    document: {
      body,
      querySelector(selector) {
        return selector === "[data-sidebar-container]"
          ? sidebarContainer
          : null;
      },
      querySelectorAll(selector) {
        return selector === "[data-root-only]" ? rootElements : [];
      },
      addEventListener(type, handler) {
        const handlers = listeners.get(type) || [];
        handlers.push(handler);
        listeners.set(type, handlers);
      },
    },
    window: {
      location: {
        hostname: "127.0.0.1",
        pathname,
        replace(destination) {
          redirects.push(destination);
        },
      },
      addEventListener() {},
    },
    fetch(url, options) {
      const pending = deferred();
      requests.push({ url, options, ...pending });
      return pending.promise;
    },
  });

  installAuthRequest(context);
  vm.runInContext(sidebarSource, context);

  return {
    access: context.window.AegironPageAccess,
    body,
    requests,
    redirects,
    visibilityChanges,
    get rootElements() {
      return rootElements;
    },
    loadSidebar() {
      rootElements = ["user-management", "second-root-only-item"].map((id) => {
        let display = "none";
        return {
          id,
          style: {
            get display() {
              return display;
            },
            set display(value) {
              display = value;
              visibilityChanges.push({ id, display: value });
            },
          },
        };
      });
      for (const handler of listeners.get("component:loaded") || []) {
        handler({ detail: { name: "sidebar" } });
      }
    },
  };
}

function assertVisibility(harness, visible) {
  assert.equal(harness.rootElements.length, 2);
  for (const element of harness.rootElements) {
    assert.equal(element.style.display, visible ? "" : "none", element.id);
  }
}

function assertAuthRequestCount(harness, expected) {
  assert.equal(
    harness.requests.filter((request) => request.url.endsWith("/api/auth/me"))
      .length,
    expected,
    "component loading must reuse the page access check",
  );
}

for (const role of ["ROOT", "ADMIN", "OPERATOR", "VIEWER", "USER"]) {
  for (const order of ["auth-first", "component-first"]) {
    test(`${role} ROOT-only visibility is correct when ${order}`, async () => {
      const harness = setup();
      if (order === "component-first") {
        harness.loadSidebar();
        assertVisibility(harness, false);
      }

      harness.requests[0].resolve(response(200, { user: { role } }));
      const result = await harness.access.ready;
      assert.equal(result.allowed, true);
      assert.equal(result.user.role, role);

      if (order === "auth-first") harness.loadSidebar();
      await flush();
      assertVisibility(harness, role === "ROOT");
      assertAuthRequestCount(harness, 1);
      assert.equal(harness.requests.length, 1);
      assert.deepEqual(harness.redirects, []);
    });
  }
}

const failedChecks = [
  {
    name: "401",
    reason: "unauthenticated",
    settle: (request) => request.resolve(response(401)),
  },
  {
    name: "authentication error",
    reason: "authentication-error",
    settle: (request) => request.resolve(response(500)),
  },
  {
    name: "network failure",
    reason: "network-error",
    settle: (request) => request.reject(new Error("offline")),
  },
  {
    name: "missing authenticated user",
    reason: "missing-user",
    settle: (request) => request.resolve(response(200)),
  },
];

for (const failure of failedChecks) {
  for (const order of ["auth-first", "component-first"]) {
    test(`${failure.name} keeps ROOT-only items hidden when ${order}`, async () => {
      const harness = setup();
      if (order === "component-first") harness.loadSidebar();
      failure.settle(harness.requests[0]);
      const result = await harness.access.ready;
      if (order === "auth-first") harness.loadSidebar();
      await flush();

      assert.equal(result.allowed, false);
      assert.equal(result.reason, failure.reason);
      assert.equal(harness.body.dataset.pageAccessState, "denied");
      assertVisibility(harness, false);
      assertAuthRequestCount(harness, 1);
      assert.deepEqual(harness.redirects, ["index.html"]);
    });
  }
}

for (const order of ["auth-first", "component-first"]) {
  test(`user-management 403 keeps ROOT-only items hidden when ${order}`, async () => {
    const harness = setup({
      pathname: "/user-management.html",
      authorizationEndpoint: "/api/auth/users",
    });
    if (order === "component-first") harness.loadSidebar();

    harness.requests[0].resolve(response(200, { user: { role: "ROOT" } }));
    await flush();
    assert.equal(harness.requests.length, 2);
    assert.equal(harness.requests[1].url, "http://127.0.0.1:3000/api/auth/users");
    if (order === "component-first") assertVisibility(harness, false);

    harness.requests[1].resolve(response(403));
    const result = await harness.access.ready;
    if (order === "auth-first") harness.loadSidebar();
    await flush();

    assert.equal(result.allowed, false);
    assert.equal(result.reason, "forbidden");
    assert.equal(harness.body.dataset.pageAccessState, "denied");
    assertVisibility(harness, false);
    assertAuthRequestCount(harness, 1);
    assert.equal(harness.requests.length, 2);
    assert.deepEqual(harness.redirects, ["dashboard.html"]);
  });
}

for (const failure of failedChecks) {
  test(`${failure.name} on recheck clears previously visible ROOT-only items`, async () => {
    const harness = setup();
    harness.loadSidebar();
    harness.requests[0].resolve(response(200, { user: { role: "ROOT" } }));
    await harness.access.ready;
    await flush();
    assertVisibility(harness, true);

    const recheck = harness.access.recheck();
    assertVisibility(harness, false);
    failure.settle(harness.requests[1]);
    const result = await recheck;
    await flush();

    assert.equal(result.allowed, false);
    assert.equal(result.reason, failure.reason);
    assertVisibility(harness, false);
    assertAuthRequestCount(harness, 2);
    assert.deepEqual(harness.redirects, ["index.html"]);
  });
}

test("a superseded sidebar callback cannot restore ROOT visibility during an ADMIN recheck", async () => {
  const harness = setup();
  harness.requests[0].resolve(response(200, { user: { role: "ROOT" } }));
  await harness.access.ready;

  // The component callback captures the settled ROOT check. Start the recheck
  // synchronously so that callback resumes after the current check has changed.
  harness.loadSidebar();
  const recheck = harness.access.recheck();
  assertVisibility(harness, false);
  harness.visibilityChanges.length = 0;
  harness.requests[1].resolve(response(200, { user: { role: "ADMIN" } }));
  const result = await recheck;
  await flush();

  assert.equal(result.allowed, true);
  assert.equal(result.user.role, "ADMIN");
  assertVisibility(harness, false);
  assert.equal(
    harness.visibilityChanges.some((change) => change.display === ""),
    false,
    "a superseded component callback must never reveal a previous ROOT role",
  );
  assertAuthRequestCount(harness, 2);
  assert.equal(harness.requests.length, 2);
});

for (const [olderRole, currentRole] of [["ROOT", "ADMIN"], ["ADMIN", "ROOT"]]) {
  test("late " + olderRole + " cannot replace accepted " + currentRole + " visibility", async () => {
    const harness = setup();
    harness.loadSidebar();
    const older = harness.access.ready;
    const current = harness.access.recheck();
    harness.requests[1].resolve(response(200, { user: { role: currentRole } }));
    assert.equal((await current).user.role, currentRole);
    harness.requests[0].resolve(response(200, { user: { role: olderRole } }));
    await older;
    assert.equal((await harness.access.ready).user.role, currentRole);
    assertVisibility(harness, currentRole === "ROOT");
    assert.equal(harness.body.dataset.pageAccessState, "allowed");
    assert.deepEqual(harness.redirects, []);
  });
}

test("late unauthorized response cannot redirect an accepted session", async () => {
  const harness = setup();
  const older = harness.access.ready;
  const current = harness.access.recheck();
  harness.requests[1].resolve(response(200, { user: { role: "ROOT" } }));
  await current;
  harness.loadSidebar();
  await flush();
  harness.requests[0].resolve(response(401));
  await older;
  assertVisibility(harness, true);
  assert.equal(harness.body.dataset.pageAccessState, "allowed");
  assert.deepEqual(harness.redirects, []);
});

test("late page authorization failure cannot redirect a newer allowed check", async () => {
  const harness = setup({ authorizationEndpoint: "/api/auth/users" });
  const older = harness.access.ready;
  harness.requests[0].resolve(response(200, { user: { role: "ROOT" } }));
  await flush();
  const current = harness.access.recheck();
  harness.requests[2].resolve(response(200, { user: { role: "ROOT" } }));
  await flush();
  harness.requests[3].resolve(response(200));
  await current;
  harness.requests[1].resolve(response(403));
  await older;
  assert.equal(harness.body.dataset.pageAccessState, "allowed");
  assert.deepEqual(harness.redirects, []);
});
