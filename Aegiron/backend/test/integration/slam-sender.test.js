import "./require-owned-postgres.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";

const integrationDirectory = fileURLToPath(new URL("../../../integrations/slam/", import.meta.url));
const bundledPython = path.join(homedir(), ".cache", "codex-runtimes", "codex-primary-runtime",
  "dependencies", "python", "python.exe");
const fixtureAuthorization = "Bearer aegiron-slam-sender-fixture";

function runPython(binary, arguments_, children, signal) {
  return new Promise((resolve, reject) => {
    // No application environment, database URL, real session or password is
    // forwarded to this isolated Python process.
    const environment = { PYTHONUTF8: "1", PYTHONDONTWRITEBYTECODE: "1" };
    for (const name of ["SystemRoot", "WINDIR", "TEMP", "TMP"]) {
      if (process.env[name] !== undefined) environment[name] = process.env[name];
    }
    const child = spawn(binary, arguments_, { cwd: integrationDirectory, env: environment,
      windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    children.add(child);
    let stdout = "", stderr = "", finished = false;
    const finish = (error, result) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      if (error) reject(error); else resolve(result);
    };
    const abort = () => { child.kill(); finish(new Error("SLAM sender fixture cancelled.")); };
    const timer = setTimeout(() => {
      child.kill(); finish(new Error("SLAM sender fixture exceeded 15 seconds."));
    }, 15_000);
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString("utf8");
      if (Buffer.byteLength(stdout) > 64 * 1024) {
        child.kill(); finish(new Error("SLAM sender fixture produced excessive output."));
      }
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
      if (Buffer.byteLength(stderr) > 16 * 1024) {
        child.kill(); finish(new Error("SLAM sender fixture produced excessive diagnostics."));
      }
    });
    child.on("error", () => finish(new Error("Could not start the configured Python executable.")));
    child.on("close", (code) => {
      children.delete(child);
      if (code !== 0) finish(new Error(`SLAM sender fixture exited with code ${code}: ${stderr.trim()}`));
      else finish(null, stdout);
    });
  });
}

async function closeServer(server) {
  if (!server?.listening) return;
  await new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); });
}

const pythonFixture = String.raw`
from copy import deepcopy
import json
import math
import os
import sys
from send_map import MapDeliveryError, prepare_map, send_prepared_map

assert "DATABASE_URL" not in os.environ
robot_id, observed_at, message_id, origin = sys.argv[1:]
payload = {
    "source": "slam-laptop", "messageId": message_id, "observedAt": observed_at,
    "map": {"frameId": "map", "width": 3, "height": 2, "resolutionM": 0.05,
            "origin": {"xM": -1.25, "yM": 2.5, "yawRad": math.pi / 2},
            "cells": [0, 100, -1, 50, 0, 100]},
    "robotPose": {"xM": 0.0, "yM": 0.0, "yawRad": -math.pi / 4},
}
prepared = prepare_map(payload)
original = bytes(prepared)
authentication = lambda: {"Authorization": "Bearer aegiron-slam-sender-fixture"}
first = send_prepared_map(origin, robot_id, prepared, authentication, timeout_seconds=3)
retry = send_prepared_map(origin, robot_id, prepared, authentication, timeout_seconds=3)
changed = deepcopy(payload)
changed["map"]["cells"][0] = 1
try:
    send_prepared_map(origin, robot_id, prepare_map(changed), authentication, timeout_seconds=3)
    raise AssertionError("Different map content reused the original message identity.")
except MapDeliveryError as error:
    conflict_status = error.status
assert prepared == original
print(json.dumps({"first": first, "retry": retry,
                  "conflictStatus": conflict_status, "preparedUnchanged": prepared == original}))
`;

test("Python SLAM sender: production HTTP stores one rotated map, confirms retry and rolls back PostgreSQL fixtures",
  { timeout: 60_000 }, async (t) => {
    const python = process.env.AEGIRON_TEST_PYTHON || (process.platform === "win32" ? bundledPython : null);
    if (!python || !existsSync(python)) {
      t.skip("Set AEGIRON_TEST_PYTHON to an existing Python 3.10+ executable.");
      return;
    }
    const robotId = randomUUID(), suffix = randomUUID();
    const observedAt = new Date(Date.now() - 500).toISOString();
    const rollback = new Error("Intentional SLAM sender fixture rollback");
    const children = new Set();
    let prisma, server, storedMapId, confirmed = false, transactionError;
    try {
      ({ prisma } = await import("../../src/config/database.js"));
      const runTransaction = prisma.$transaction.bind(prisma);
      try {
        await runTransaction(async (tx) => {
          await tx.robot.create({ data: { id: robotId, code: `slam-send-${suffix}`, name: "Rollback SLAM sender robot" } });
          // Both production services share this actual rollback-only connection.
          // No production middleware, security policy or service is mocked.
          t.mock.module(new URL("../../src/config/database.js", import.meta.url), {
            namedExports: { prisma: { $transaction: (callback) => callback(tx),
              robot: tx.robot, slamMapSnapshot: tx.slamMapSnapshot, $queryRaw: tx.$queryRaw.bind(tx) } },
          });
          const controller = await import("../../src/controllers/slam-map.controller.js");
          const requests = [], applicationErrors = [];
          const app = express();
          app.disable("x-powered-by");
          // This synthetic Authorization check protects only the local test
          // harness. It does not claim the production app accepts Bearer auth;
          // application-acceptance.test.js separately verifies real login guards.
          app.use((request, response, next) => {
            if (request.get("Authorization") !== fixtureAuthorization) {
              return response.status(401).json({ error: { code: "SLAM_FIXTURE_AUTH_REQUIRED" } });
            }
            const item = { method: request.method, path: request.path, status: null };
            requests.push(item);
            response.once("finish", () => { item.status = response.statusCode; });
            return next();
          });
          app.use(express.json({ limit: "2mb" }));
          app.post("/api/robots/:robotId/slam/maps", controller.createRobotSlamMap);
          app.get("/api/robots/:robotId/slam/maps/latest", controller.getLatestRobotSlamMap);
          app.use((error, request, response, next) => {
            applicationErrors.push({ status: Number.isInteger(error.status) ? error.status : 500 });
            return response.status(Number.isInteger(error.status) ? error.status : 500)
              .json({ error: { code: "SLAM_FIXTURE_REQUEST_ERROR" } });
          });
          server = await new Promise((resolve, reject) => {
            const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
            listener.once("error", reject);
          });
          const origin = `http://127.0.0.1:${server.address().port}`;
          const output = await runPython(python, ["-B", "-c", pythonFixture,
            robotId, observedAt, `map-${suffix}`, origin], children, t.signal);
          const { first, retry, conflictStatus, preparedUnchanged } = JSON.parse(output);
          storedMapId = first.map_id;
          assert.match(storedMapId, /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
          assert.equal(first.was_created, true);
          assert.equal(first.observed_at, observedAt);
          assert.equal(Number.isFinite(Date.parse(first.received_at)), true);
          assert.equal(retry.was_created, false);
          assert.equal(retry.map_id, storedMapId);
          assert.equal(retry.observed_at, first.observed_at);
          assert.equal(retry.received_at, first.received_at);
          assert.equal(conflictStatus, 409);
          assert.equal(preparedUnchanged, true);
          assert.deepEqual(applicationErrors.map((error) => error.status), [409]);
          const latestResponse = await fetch(`${origin}/api/robots/${robotId}/slam/maps/latest`, {
            headers: { Authorization: fixtureAuthorization }, signal: AbortSignal.timeout(5_000),
          });
          assert.equal(latestResponse.status, 200);
          const latest = await latestResponse.json();
          assert.equal(latest.map.id, storedMapId);
          assert.equal(latest.map.robotId, robotId);
          assert.equal(latest.map.source, "slam-laptop");
          assert.equal(latest.map.messageId, `map-${suffix}`);
          assert.equal(latest.map.frameId, "map");
          assert.equal(latest.map.width, 3);
          assert.equal(latest.map.height, 2);
          assert.equal(latest.map.resolutionM, 0.05);
          assert.deepEqual(latest.map.cells, [0, 100, -1, 50, 0, 100]);
          assert.deepEqual(latest.map.origin, { xM: -1.25, yM: 2.5, yawRad: Math.PI / 2 });
          assert.deepEqual(latest.map.robotPose, { xM: 0, yM: 0, yawRad: -Math.PI / 4 });
          assert.equal(latest.map.observedAt, first.observed_at);
          assert.equal(latest.map.receivedAt, first.received_at);
          assert.equal(latest.map.isStale, false);
          assert.equal(latest.freshness.staleAfterMs, 60_000);
          assert.deepEqual(requests.map((item) => item.status), [201, 200, 409, 200]);
          assert.equal(await tx.slamMapSnapshot.count({ where: { robotId } }), 1);
          const stored = await tx.slamMapSnapshot.findUnique({ where: { id: storedMapId } });
          assert.deepEqual(Buffer.from(stored.cellsBytes), Buffer.from([0, 100, 255, 50, 0, 100]));
          assert.equal(stored.originYawRad, Math.PI / 2);
          assert.equal(stored.robotYawRad, -Math.PI / 4);
          confirmed = true;
          await closeServer(server);
          throw rollback;
        }, { timeout: 45_000, isolationLevel: "ReadCommitted" });
        transactionError = new Error("SLAM sender fixture transaction unexpectedly committed.");
      } catch (error) {
        if (error !== rollback) transactionError = error;
      }
      assert.equal(await prisma.robot.count({ where: { id: robotId } }), 0);
      assert.equal(await prisma.slamMapSnapshot.count({ where: { robotId } }), 0);
      if (storedMapId) assert.equal(await prisma.slamMapSnapshot.count({ where: { id: storedMapId } }), 0);
      if (transactionError) throw transactionError;
      assert.equal(confirmed, true);
      t.diagnostic("Python-to-production SLAM HTTP: 201, 200, 409; latest GET 200; PostgreSQL fixture cleanup verified.");
    } finally {
      for (const child of children) child.kill();
      await closeServer(server);
      t.mock.restoreAll();
      await prisma?.$disconnect();
    }
  });
