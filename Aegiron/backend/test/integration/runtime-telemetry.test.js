import "./require-owned-postgres.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";

const integrationDirectory = fileURLToPath(new URL("../../../integrations/ai/", import.meta.url));
const bundledPython = path.join(homedir(), ".cache", "codex-runtimes", "codex-primary-runtime",
  "dependencies", "python", "python.exe");
const fixtureAuthorization = "Bearer aegiron-runtime-test-fixture";

function runPython(binary, arguments_, children, signal) {
  return new Promise((resolve, reject) => {
    // Never forward the application's database URL or real authentication to Python.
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
    const abort = () => { child.kill(); finish(new Error("Runtime sender fixture cancelled.")); };
    const timer = setTimeout(() => {
      child.kill(); finish(new Error("Runtime sender fixture exceeded 15 seconds."));
    }, 15_000);
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString("utf8");
      if (Buffer.byteLength(stdout) > 64 * 1024) {
        child.kill(); finish(new Error("Runtime sender fixture produced excessive output."));
      }
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
      if (Buffer.byteLength(stderr) > 16 * 1024) {
        child.kill(); finish(new Error("Runtime sender fixture produced excessive diagnostics."));
      }
    });
    child.on("error", () => finish(new Error("Could not start the configured Python executable.")));
    child.on("close", (code) => {
      children.delete(child);
      if (code !== 0) finish(new Error(`Runtime sender fixture exited with code ${code}: ${stderr.trim()}`));
      else finish(null, stdout);
    });
  });
}

async function closeServer(server) {
  if (!server?.listening) return;
  await new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); });
}

const pythonFixture = String.raw`
from dataclasses import asdict
import json
import sys
from aegiron_ai_client import AegironAiClient, DeliveryError, PreparedTelemetry, prepare_runtime_telemetry

robot_id, observed_at, message_id, origin = sys.argv[1:]
prepared = prepare_runtime_telemetry(robot_id, message_id=message_id,
    observed_at=observed_at, inference_engine="=ONNX, fixture",
    processing_time_ms=19.87654, objects_detected=0, inference_load_percentage=0)
original = prepared.to_json()
client = AegironAiClient(origin, auth_headers=lambda: {
    "Authorization": "Bearer aegiron-runtime-test-fixture"
}, timeout_seconds=2, max_attempts=1)
first = client.send_runtime_telemetry(prepared)
retry = client.send_runtime_telemetry(PreparedTelemetry.from_json(original))
assert isinstance(first.telemetry_id, int) and not isinstance(first.telemetry_id, bool)
assert prepared.to_json() == original
changed = prepare_runtime_telemetry(robot_id, message_id=message_id,
    observed_at=observed_at, inference_engine="=ONNX, fixture",
    processing_time_ms=21, objects_detected=1, inference_load_percentage=0)
try:
    client.send_runtime_telemetry(changed)
    raise AssertionError("Different content reused the original message identity.")
except DeliveryError as error:
    conflict_status = error.status
print(json.dumps({"first": asdict(first), "retry": asdict(retry),
    "conflictStatus": conflict_status, "preparedUnchanged": prepared.to_json() == original}))
`;

test("Runtime telemetry: HTTP stores standalone readings, deduplicates AI retries and rolls back fixtures",
  { timeout: 60_000 }, async (t) => {
    const python = process.env.AEGIRON_TEST_PYTHON || (process.platform === "win32" ? bundledPython : null);
    if (!python || !existsSync(python)) {
      t.skip("Set AEGIRON_TEST_PYTHON to an existing Python 3.10+ executable.");
      return;
    }
    let prisma, server, confirmed = false;
    const children = new Set(), storedIds = [];
    const robotId = randomUUID(), cameraId = randomUUID(), userId = randomUUID(), suffix = randomUUID();
    const deviceToken = randomBytes(32).toString("base64url");
    const deviceTokenHash = createHash("sha256").update(deviceToken).digest("hex");
    const observedAt = new Date(Date.now() - 500).toISOString();
    const espObservedAt = new Date(Date.parse(observedAt) - 500).toISOString();
    const rollback = new Error("Intentional runtime telemetry fixture rollback");
    try {
      ({ prisma } = await import("../../src/config/database.js"));
      const runTransaction = prisma.$transaction.bind(prisma);
      try {
        await runTransaction(async (tx) => {
          await tx.robot.create({ data: { id: robotId, code: `runtime-${suffix}`, name: "Runtime fixture robot", deviceTokenHash } });
          await tx.camera.create({ data: { id: cameraId, robotId, code: `runtime-${suffix}`, name: "Unused runtime fixture camera" } });
          await tx.user.create({ data: { id: userId, username: `runtime-${suffix}`, displayName: "Runtime fixture operator", passwordHash: "synthetic-not-login-hash", role: "ADMIN" } });
          // Production ingestion and read services use one real, rollback-only transaction.
          t.mock.module(new URL("../../src/config/database.js", import.meta.url), {
            namedExports: { prisma: { $transaction: (callback) => callback(tx),
              robot: tx.robot, telemetrySample: tx.telemetrySample, auditLog: tx.auditLog, $queryRaw: tx.$queryRaw.bind(tx) } },
          });
          const controller = await import("../../src/controllers/telemetry.controller.js");
          const { getLatestRobotTelemetry, getRobotTelemetrySamples } = await import("../../src/services/telemetry.service.js");
          const requests = [], applicationErrors = [];
          const app = express();
          app.disable("x-powered-by");
          app.use((request, response, next) => {
            if (request.get("Authorization") !== fixtureAuthorization) {
              return response.status(401).json({ error: { code: "FIXTURE_AUTH_REQUIRED" } });
            }
            request.auth = { user: { id: userId, role: "admin", mustChangePassword: false } };
            const item = { path: request.path, status: null };
            requests.push(item);
            response.once("finish", () => { item.status = response.statusCode; });
            return next();
          });
          app.use(express.json());
          app.post("/api/robots/:robotId/telemetry/samples", controller.createRobotTelemetrySample);
          app.use((error, request, response, next) => {
            applicationErrors.push(error);
            return response.status(Number.isInteger(error.status) ? error.status : 500)
              .json({ error: { code: "FIXTURE_REQUEST_ERROR" } });
          });
          server = await new Promise((resolve, reject) => {
            const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
            listener.once("error", reject);
          });
          const origin = `http://127.0.0.1:${server.address().port}`;
          const espResponse = await fetch(`${origin}/api/robots/${robotId}/telemetry/samples`, {
            method: "POST", headers: { Authorization: fixtureAuthorization, "X-Device-Token": deviceToken, "Content-Type": "application/json" },
            body: JSON.stringify({ source: "esp32", messageId: `esp-${suffix}`, observedAt: espObservedAt,
              data: { robotState: { currentMode: " standing ", temperatureC: 0 },
                robotBattery: { percentage: 67.25 } } }), signal: AbortSignal.timeout(5000),
          });
          assert.equal(espResponse.status, 201);
          const esp = (await espResponse.json()).telemetry;
          storedIds.push(esp.id);
          assert.deepEqual(esp.robotState, { currentMode: "standing", temperatureC: 0 });
          assert.equal(esp.ai.inferenceEngine, null);
          const output = await runPython(python, ["-c", pythonFixture, robotId, observedAt, `frame-${suffix}`, origin], children, t.signal);
          const { first, retry, conflictStatus, preparedUnchanged } = JSON.parse(output);
          storedIds.push(first.telemetry_id);
          assert.equal(first.was_created, true);
          assert.equal(Number.isInteger(first.telemetry_id), true);
          assert.equal(first.telemetry_id > 0, true);
          assert.equal(retry.was_created, false);
          assert.equal(retry.telemetry_id, first.telemetry_id);
          assert.equal(retry.observed_at, first.observed_at);
          assert.equal(retry.received_at, first.received_at);
          assert.equal(preparedUnchanged, true);
          assert.equal(conflictStatus, 409);
          assert.deepEqual(applicationErrors.map(error => error.status), [409]);
          assert.deepEqual(requests.map(item => item.status), [201, 201, 200, 409]);
          assert.equal(await tx.telemetrySample.count({ where: { robotId } }), 2);
          const stored = await tx.telemetrySample.findUnique({ where: { id: first.telemetry_id } });
          assert.equal(stored.aiInferenceEngine, "=ONNX, fixture");
          assert.equal(stored.aiProcessingTimeMs.toNumber(), 19.877);
          assert.equal(stored.aiObjectsDetected, 0);
          assert.equal(stored.robotCurrentMode, null);
          const latest = await getLatestRobotTelemetry(robotId);
          assert.deepEqual(latest.telemetry.robotState, { currentMode: "standing", temperatureC: 0 });
          assert.equal(latest.telemetry.robotBattery.percentage, 67.25);
          assert.equal(latest.telemetry.ai.inferenceEngine, "=ONNX, fixture");
          assert.equal(latest.telemetry.ai.processingTimeMs, 19.877);
          assert.equal(latest.telemetry.ai.objectsDetected, 0);
          assert.equal(latest.telemetry.ai.inferenceLoadPercentage, 0);
          const metadata = latest.telemetry.fieldMetadata;
          assert.equal(metadata.robotState.currentMode.sampleId, esp.id);
          assert.equal(metadata.robotState.temperatureC.observedAt, espObservedAt);
          assert.equal(metadata.robotState.temperatureC.isStale, false);
          for (const field of ["inferenceEngine", "processingTimeMs", "objectsDetected"]) {
            assert.equal(metadata.ai[field].sampleId, first.telemetry_id);
            assert.equal(metadata.ai[field].observedAt, observedAt);
            assert.equal(metadata.ai[field].receivedAt, first.received_at);
            assert.equal(metadata.ai[field].isStale, false);
          }
          const raw = await getRobotTelemetrySamples(robotId);
          assert.equal(raw.totalCount, 2);
          assert.deepEqual(raw.samples.map(sample => sample.id), [first.telemetry_id, esp.id]);
          assert.deepEqual(raw.samples[0].robotState, { currentMode: null, temperatureC: null });
          assert.equal(raw.samples[1].ai.objectsDetected, null);
          assert.equal(await tx.detection.count({ where: { cameraId } }), 0);
          assert.equal(await tx.alert.count({ where: { detections: { some: { cameraId } } } }), 0);

          async function postSample(source, label, data) {
            const headers = {
              Authorization: fixtureAuthorization,
              "Content-Type": "application/json",
            };
            if (source === "esp32") {
              headers["X-Device-Token"] = deviceToken;
            }
            return fetch(`${origin}/api/robots/${robotId}/telemetry/samples`, {
              method: "POST",
              headers,
              body: JSON.stringify({
                source,
                messageId: `${label}-${suffix}`,
                observedAt,
                data,
              }),
              signal: AbortSignal.timeout(5000),
            });
          }

          const modeResponse = await postSample("esp32", "mode-only", {
            robotState: { currentMode: "standing" },
          });
          assert.equal(modeResponse.status, 201, "Mode-only telemetry must be stored");
          const { telemetry: mode } = await modeResponse.json();
          storedIds.push(mode.id);
          assert.deepEqual(mode.robotState, { currentMode: "standing", temperatureC: null });
          assert.equal(mode.robotBattery.percentage, null);

          const temperatureResponse = await postSample("esp32", "temperature-only", {
            robotState: { temperatureC: 0 },
          });
          assert.equal(temperatureResponse.status, 201, "Temperature-only telemetry must be stored");
          const { telemetry: temperature } = await temperatureResponse.json();
          storedIds.push(temperature.id);
          assert.deepEqual(temperature.robotState, { currentMode: null, temperatureC: 0 });

          const frameMetrics = {
            inferenceEngine: "Runtime fixture",
            processingTimeMs: 12.5,
            objectsDetected: 0,
          };
          const frameResponse = await postSample("ai-worker", "frame-only", { ai: frameMetrics });
          assert.equal(frameResponse.status, 201, "Frame-only telemetry must be stored");
          const { telemetry: frame } = await frameResponse.json();
          storedIds.push(frame.id);
          assert.deepEqual(frame.ai, { inferenceLoadPercentage: null, ...frameMetrics });

          const frameRetry = await postSample("ai-worker", "frame-only", { ai: frameMetrics });
          assert.equal(frameRetry.status, 200);
          assert.equal((await frameRetry.json()).telemetry.id, frame.id);
          const frameConflict = await postSample("ai-worker", "frame-only", {
            ai: { ...frameMetrics, objectsDetected: 1 },
          });
          assert.equal(frameConflict.status, 409);
          const emptyResponse = await postSample("esp32", "empty", {});
          assert.equal(emptyResponse.status, 400);
          const incompleteFrame = await postSample("ai-worker", "incomplete-frame", {
            ai: { objectsDetected: 0 },
          });
          assert.equal(incompleteFrame.status, 400);
          assert.equal(await tx.telemetrySample.count({ where: { robotId } }), 5);

          confirmed = true;
          await closeServer(server);
          throw rollback;
        }, { timeout: 45_000, isolationLevel: "ReadCommitted" });
        assert.fail("Runtime fixture transaction unexpectedly committed.");
      } catch (error) {
        if (error !== rollback) throw error;
      }
      assert.equal(confirmed, true);
      assert.equal(await prisma.robot.count({ where: { id: robotId } }), 0);
      assert.equal(await prisma.user.count({ where: { id: userId } }), 0);
      assert.equal(await prisma.auditLog.count({ where: { targetId: robotId } }), 0);
      assert.equal(await prisma.camera.count({ where: { id: cameraId } }), 0);
      assert.equal(await prisma.telemetrySample.count({ where: { id: { in: storedIds } } }), 0);
    } finally {
      for (const child of children) child.kill();
      await closeServer(server);
      await prisma?.$disconnect();
    }
  });
