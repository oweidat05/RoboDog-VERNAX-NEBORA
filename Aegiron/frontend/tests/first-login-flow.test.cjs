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
const loginSource = readFileSync(
  join(__dirname, "../assets/js/pages/login.js"),
  "utf8",
);
const changePasswordSource = readFileSync(
  join(__dirname, "../assets/js/pages/change-password.js"),
  "utf8",
);

function response(status, body) {
  return {
    status,
    ok: status >= 200 && status < 300,
    async json() {
      return body;
    },
  };
}

async function loadPageGuard(pathname, user) {
  const replaced = [];
  const calls = [];
  const body = {
    dataset: {},
    setAttribute(name, value) {
      this.dataset[name.replace(/^data-/, "").replaceAll("-", "_")] = value;
    },
  };
  const context = vm.createContext({
    console,
    document: {
      body,
      querySelector() {
        return null;
      },
      querySelectorAll() {
        return [];
      },
      addEventListener() {},
    },
    window: {
      location: {
        hostname: "127.0.0.1",
        pathname,
        replace(destination) {
          replaced.push(destination);
        },
      },
      addEventListener() {},
    },
    fetch: async (url) => {
      calls.push(url);
      return response(200, { user });
    },
  });

  installAuthRequest(context);
  vm.runInContext(sidebarSource, context);
  const accessResult = await context.window.AegironPageAccess.ready;

  return { accessResult, replaced, calls, body: body.dataset };
}

function loadLoginPage(mustChangePassword) {
  const elements = new Map();
  const listeners = new Map();
  const makeElement = (value = "") => ({
    value,
    type: "password",
    innerHTML: "",
    disabled: false,
    style: {},
    addEventListener(type, handler) {
      listeners.set(type, handler);
    },
    setAttribute() {},
  });

  const form = makeElement();
  const loginButton = makeElement();
  const passwordToggle = makeElement();
  const passwordToggleIcon = makeElement();
  const errorBanner = makeElement();
  form.querySelector = () => loginButton;
  elements.set("operator-login-form", form);
  elements.set("operator-username", makeElement("operator1"));
  elements.set("operator-password", makeElement("temporary-password"));
  elements.set("login-error-message", errorBanner);

  const location = {
    hostname: "127.0.0.1",
    href: "",
  };
  const context = vm.createContext({
    console,
    document: {
      getElementById(id) {
        return elements.get(id) || null;
      },
      querySelector(selector) {
        if (selector === ".password-toggle") return passwordToggle;
        if (selector === ".password-toggle-icon") return passwordToggleIcon;
        return null;
      },
      createElement() {
        return makeElement();
      },
    },
    window: { location },
    fetch: async () => response(200, { user: { mustChangePassword } }),
  });

  installAuthRequest(context);
  vm.runInContext(loginSource, context);
  return {
    location,
    submit: listeners.get("submit"),
  };
}

function loadChangePasswordPage() {
  const elements = new Map();
  const listeners = new Map();
  const makeElement = (value = "") => ({
    value,
    hidden: true,
    disabled: false,
    textContent: "",
    setAttribute() {},
    addEventListener(type, handler) {
      listeners.set(type, handler);
    },
  });

  const form = makeElement();
  const currentPassword = makeElement("temporary-password");
  const newPassword = makeElement("a-new-password");
  const confirmPassword = makeElement("a-new-password");
  const submitButton = makeElement();
  const submitLabel = makeElement();
  const loadingLabel = makeElement();
  const errorMessage = makeElement();
  const successMessage = makeElement();
  elements.set("change-password-form", form);
  elements.set("current-password", currentPassword);
  elements.set("new-password", newPassword);
  elements.set("confirm-password", confirmPassword);
  elements.set("change-password-submit", submitButton);
  elements.set("change-password-submit-label", submitLabel);
  elements.set("change-password-loading", loadingLabel);
  elements.set("change-password-error", errorMessage);
  elements.set("change-password-success", successMessage);

  const calls = [];
  const replaced = [];
  let timeoutCallback;
  const context = vm.createContext({
    console,
    document: {
      getElementById(id) {
        return elements.get(id);
      },
    },
    window: {
      location: {
        hostname: "127.0.0.1",
        replace(destination) {
          replaced.push(destination);
        },
      },
      setTimeout(callback) {
        timeoutCallback = callback;
        return 1;
      },
    },
    fetch: async (url) => {
      calls.push(url);
      if (url.endsWith("/change-password")) {
        return response(200, {
          user: { mustChangePassword: false },
        });
      }
      return response(200, {
        user: { mustChangePassword: false },
      });
    },
  });

  installAuthRequest(context);
  vm.runInContext(changePasswordSource, context);
  return {
    submit: listeners.get("submit"),
    successMessage,
    calls,
    replaced,
    runRedirect() {
      timeoutCallback();
    },
  };
}

test("first-login page guard redirects temporary-password users without a loop", async () => {
  const dashboard = await loadPageGuard("/dashboard.html", {
    mustChangePassword: true,
  });
  assert.equal(dashboard.accessResult.allowed, false);
  assert.equal(dashboard.accessResult.reason, "password-change-required");
  assert.deepEqual(dashboard.replaced, ["change-password.html"]);

  const changePassword = await loadPageGuard("/change-password.html", {
    mustChangePassword: true,
  });
  assert.equal(changePassword.accessResult.allowed, true);
  assert.deepEqual(changePassword.replaced, []);
});

test("completed users can access dashboard and are redirected away from change-password", async () => {
  const dashboard = await loadPageGuard("/dashboard.html", {
    mustChangePassword: false,
  });
  assert.equal(dashboard.accessResult.allowed, true);

  const changePassword = await loadPageGuard("/change-password.html", {
    mustChangePassword: false,
  });
  assert.equal(changePassword.accessResult.allowed, false);
  assert.deepEqual(changePassword.replaced, ["dashboard.html"]);
});

test("login redirects first-login users to change-password and regular users to dashboard", async () => {
  const firstLogin = loadLoginPage(true);
  await firstLogin.submit({ preventDefault() {} });
  assert.equal(firstLogin.location.href, "change-password.html");

  const regularLogin = loadLoginPage(false);
  await regularLogin.submit({ preventDefault() {} });
  assert.equal(regularLogin.location.href, "dashboard.html");
});

test("change-password submits the existing endpoint and redirects after server confirmation", async () => {
  const page = loadChangePasswordPage();
  await page.submit({ preventDefault() {} });

  assert.deepEqual(page.calls, [
    "http://127.0.0.1:3000/api/auth/change-password",
    "http://127.0.0.1:3000/api/auth/me",
  ]);
  assert.match(page.successMessage.textContent, /Password changed successfully/);
  page.runRedirect();
  assert.deepEqual(page.replaced, ["dashboard.html"]);
});
