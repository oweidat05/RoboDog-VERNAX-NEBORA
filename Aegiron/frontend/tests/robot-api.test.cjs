const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const apiSource = readFileSync(
  join(__dirname, "../assets/js/api/robot-api.js"),
  "utf8",
);

test("robot API requests fresh authenticated data and clears its timeout", async () => {
  let requestedUrl;
  let requestOptions;
  let clearedTimeoutId;

  const window = {
    location: {
      hostname: "127.0.0.1",
      href: "",
    },
    AbortController,
    setTimeout() {
      return 17;
    },
    clearTimeout(timeoutId) {
      clearedTimeoutId = timeoutId;
    },
    async fetch(url, options) {
      requestedUrl = url;
      requestOptions = options;

      return {
        status: 200,
        ok: true,
        async json() {
          return {
            robots: [
              {
                id: "robot-1",
                code: "AEGIRON-01",
                name: "AEGIRON Robot 01",
              },
            ],
          };
        },
      };
    },
  };

  vm.runInNewContext(apiSource, { window });

  const robots = await window.aegironRobotApi.getRobots();

  assert.equal(requestedUrl, "http://127.0.0.1:3000/api/robots");
  assert.equal(requestOptions.method, "GET");
  assert.equal(requestOptions.credentials, "include");
  assert.equal(requestOptions.cache, "no-store");
  assert.equal(requestOptions.signal.aborted, false);
  assert.equal(clearedTimeoutId, 17);
  assert.equal(robots.length, 1);
  assert.equal(robots[0].code, "AEGIRON-01");
});

test("robot API aborts a request that exceeds its timeout", async () => {
  let requestOptions;
  let timerCleared = false;

  const window = {
    location: {
      hostname: "127.0.0.1",
      href: "",
    },
    AbortController,
    setTimeout(callback) {
      queueMicrotask(callback);
      return 23;
    },
    clearTimeout(timeoutId) {
      assert.equal(timeoutId, 23);
      timerCleared = true;
    },
    fetch(_url, options) {
      requestOptions = options;

      return new Promise((_resolve, reject) => {
        options.signal.addEventListener(
          "abort",
          () => {
            const error = new Error("aborted");
            error.name = "AbortError";
            reject(error);
          },
          { once: true },
        );
      });
    },
  };

  vm.runInNewContext(apiSource, { window });

  await assert.rejects(
    window.aegironRobotApi.getRobots(),
    (error) =>
      error.name === "TimeoutError" && error.code === "REQUEST_TIMEOUT",
  );

  assert.equal(requestOptions.signal.aborted, true);
  assert.equal(timerCleared, true);
});

test("robot API reports malformed successful JSON instead of an empty robot list", async () => {
  let timerCleared = false;

  const window = {
    location: {
      hostname: "127.0.0.1",
      href: "",
    },
    AbortController,
    setTimeout() {
      return 29;
    },
    clearTimeout(timeoutId) {
      assert.equal(timeoutId, 29);
      timerCleared = true;
    },
    async fetch() {
      return {
        status: 200,
        ok: true,
        async json() {
          throw new SyntaxError("Unexpected end of JSON input");
        },
      };
    },
  };

  vm.runInNewContext(apiSource, { window });

  await assert.rejects(
    window.aegironRobotApi.getRobots(),
    (error) =>
      error.name === "InvalidResponseError" &&
      error.code === "INVALID_JSON_RESPONSE",
  );

  assert.equal(timerCleared, true);
});

test("robot API preserves a timeout while reading the response body", async () => {
  let timeoutCallback;
  let requestSignal;
  let timerCleared = false;
  let markBodyStarted;

  const bodyStarted = new Promise((resolve) => {
    markBodyStarted = resolve;
  });

  const window = {
    location: {
      hostname: "127.0.0.1",
      href: "",
    },
    AbortController,
    setTimeout(callback) {
      timeoutCallback = callback;
      return 37;
    },
    clearTimeout(timeoutId) {
      assert.equal(timeoutId, 37);
      timerCleared = true;
    },
    async fetch(_url, options) {
      requestSignal = options.signal;

      return {
        status: 200,
        ok: true,
        json() {
          markBodyStarted();

          return new Promise((_resolve, reject) => {
            requestSignal.addEventListener(
              "abort",
              () => {
                const error = new Error("aborted while reading body");
                error.name = "AbortError";
                reject(error);
              },
              { once: true },
            );
          });
        },
      };
    },
  };

  vm.runInNewContext(apiSource, { window });

  const robotsPromise = window.aegironRobotApi.getRobots();

  await bodyStarted;
  timeoutCallback();

  await assert.rejects(
    robotsPromise,
    (error) =>
      error.name === "TimeoutError" && error.code === "REQUEST_TIMEOUT",
  );

  assert.equal(requestSignal.aborted, true);
  assert.equal(timerCleared, true);
});

test("robot API accepts only an explicit robot array as a successful response", async () => {
  async function loadRobots(responseBody) {
    const window = {
      location: {
        hostname: "127.0.0.1",
        href: "",
      },
      AbortController,
      setTimeout() {
        return 41;
      },
      clearTimeout() {},
      async fetch() {
        return {
          status: 200,
          ok: true,
          async json() {
            return responseBody;
          },
        };
      },
    };

    vm.runInNewContext(apiSource, { window });

    return window.aegironRobotApi.getRobots();
  }

  assert.deepEqual(await loadRobots({ robots: [] }), []);

  await assert.rejects(
    loadRobots({}),
    (error) => error.code === "INVALID_ROBOTS_RESPONSE",
  );

  await assert.rejects(
    loadRobots(null),
    (error) => error.code === "INVALID_JSON_RESPONSE",
  );
});

test("robot API rejects incomplete endpoint response envelopes", async () => {
  const window = {
    location: {
      hostname: "127.0.0.1",
      href: "",
    },
    AbortController,
    setTimeout() {
      return 43;
    },
    clearTimeout() {},
    async fetch() {
      return {
        status: 200,
        ok: true,
        async json() {
          return {};
        },
      };
    },
  };

  vm.runInNewContext(apiSource, { window });

  const invalidCalls = [
    [
      () => window.aegironRobotApi.getRobotSystemStatus("robot-1"),
      "INVALID_SYSTEM_STATUS_RESPONSE",
    ],
    [
      () => window.aegironRobotApi.getRobotHeartbeatHistory("robot-1"),
      "INVALID_HEARTBEAT_RESPONSE",
    ],
    [
      () => window.aegironRobotApi.getLatestRobotTelemetry("robot-1"),
      "INVALID_TELEMETRY_RESPONSE",
    ],
  ];

  for (const [request, expectedCode] of invalidCalls) {
    await assert.rejects(request(), (error) => error.code === expectedCode);
  }
});

test("robot API redirects an unauthenticated browser to login", async () => {
  const window = {
    location: {
      hostname: "127.0.0.1",
      href: "system-status.html",
    },
    AbortController,
    setTimeout() {
      return 31;
    },
    clearTimeout() {},
    async fetch() {
      return {
        status: 401,
        ok: false,
      };
    },
  };

  vm.runInNewContext(apiSource, { window });

  const robots = await window.aegironRobotApi.getRobots();

  assert.equal(robots.length, 0);
  assert.equal(window.location.href, "index.html");
});
