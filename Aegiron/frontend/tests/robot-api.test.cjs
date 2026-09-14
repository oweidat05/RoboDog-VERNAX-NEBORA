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
