import "./require-owned-postgres.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import sharp from "sharp";

const integrationDirectory = fileURLToPath(new URL("../../../integrations/ai/", import.meta.url));
const fixtureAuthorization = "Bearer aegiron-integration-test-fixture";
const bundledPython = path.join(homedir(), ".cache", "codex-runtimes", "codex-primary-runtime",
  "dependencies", "python", "python.exe");

// The fixture never reads a real login or sends database credentials to Python.
function pythonEnvironment() {
  const environment = { PYTHONUTF8: "1", PYTHONDONTWRITEBYTECODE: "1" };
  for (const name of ["SystemRoot", "WINDIR", "TEMP", "TMP"]) {
    if (process.env[name] !== undefined) environment[name] = process.env[name];
  }
  return environment;
}

function runPython(binary, arguments_, children, signal) {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, arguments_, { cwd: integrationDirectory, env: pythonEnvironment(),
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
    const abort = () => { child.kill(); finish(new Error("Python sender fixture was cancelled.")); };
    const timer = setTimeout(() => {
      child.kill(); finish(new Error("Python sender fixture exceeded its 15 second limit."));
    }, 15_000);
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString("utf8");
      if (Buffer.byteLength(stdout) > 64 * 1024) {
        child.kill(); finish(new Error("Python sender fixture produced excessive output."));
      }
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
      if (Buffer.byteLength(stderr) > 16 * 1024) {
        child.kill(); finish(new Error("Python sender fixture produced excessive diagnostics."));
      }
    });
    child.on("error", () => finish(new Error("Could not start the configured Python executable.")));
    child.on("close", (code) => {
      children.delete(child);
      if (code !== 0) finish(new Error(`Python sender fixture exited with code ${code}: ${stderr.trim()}`));
      else finish(null, stdout);
    });
  });
}

async function closeServer(server) {
  if (!server?.listening) return;
  await new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  });
}

const pythonFixture = String.raw`
import base64
from dataclasses import asdict
import json
from pathlib import Path
import sys
from aegiron_ai_client import AegironAiClient, PreparedDetection, prepare_detection
from ai_outbox import AegironOutbox

spec = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
frame = Path(sys.argv[2]).read_bytes()
snapshot = dict(spec["snapshot"])
snapshot["dataBase64"] = base64.b64encode(frame).decode("ascii")
prepared = prepare_detection(spec["robotId"], spec["detection"], snapshot)
saved = Path(sys.argv[3])
with saved.open("x", encoding="utf-8") as output:
    output.write(prepared.to_json())
original = saved.read_bytes()
client = AegironAiClient(sys.argv[4], auth_headers=lambda: {
    "Authorization": "Bearer aegiron-integration-test-fixture"
}, timeout_seconds=2, max_attempts=1)
outbox_path = saved.parent / "outbox.sqlite3"
outbox = AegironOutbox(outbox_path)
queued = outbox.enqueue(PreparedDetection.from_json(saved.read_text(encoding="utf-8")))
processed = outbox.process_one(client)
assert processed.outcome == "sent"
reopened = AegironOutbox(outbox_path)
idle = reopened.process_one(client)
stored = reopened.get(queued.local_id)
assert stored.receipt == processed.receipt
second = client.deliver(PreparedDetection.from_json(saved.read_text(encoding="utf-8")))
assert saved.read_bytes() == original
print(json.dumps({"first": processed.receipt, "retry": asdict(second),
    "outbox": reopened.summary(), "restartOutcome": idle.outcome,
    "storedState": stored.state, "attempts": stored.attempts}))
`;

test("Python outbox: HTTP controllers store one detection, alert and image; restart and retry preserve identity",
  { timeout: 60_000 }, async (t) => {
    const python = process.env.AEGIRON_TEST_PYTHON || (process.platform === "win32" ? bundledPython : null);
    if (!python || !existsSync(python)) {
      t.skip("Set AEGIRON_TEST_PYTHON to an existing Python 3.10+ executable; no system Python stub is used.");
      return;
    }
    let prisma, server, temporaryDirectory;
    const children = new Set();
    const robotId = randomUUID(), cameraId = randomUUID(), eventId = randomUUID(), suffix = randomUUID();
    const modelName = `sender-${suffix}`;
    const rollback = new Error("Intentional AI sender fixture rollback");
    let confirmed = false, storedDetectionId, storedAlertId, storedMediaId;
    try {
      ({ prisma } = await import("../../src/config/database.js"));
      const runTransaction = prisma.$transaction.bind(prisma);
      temporaryDirectory = await mkdtemp(path.join(tmpdir(), "aegiron-ai-sender-test-"));
      const image = await sharp({ create: { width: 80, height: 60, channels: 3,
        background: { r: 24, g: 100, b: 144 } } }).png().toBuffer();
      const stamp = new Date().toISOString();
      const boundingBox = { x: 0.25, y: 0.125, width: 0.5, height: 0.75 };
      const fixture = { robotId, detection: { detectionId: eventId, cameraId,
        model: { name: modelName, version: "rollback-only" },
        objectType: "synthetic-sender-test", confidence: 0.89675, severity: "caution", detectedAt: stamp,
        gps: { latitude: 31.9539494, longitude: 35.9106354, altitudeM: 760.555, observedAt: stamp } },
      snapshot: { mimeType: "image/png", capturedAt: stamp, boundingBox } };
      const fixturePath = path.join(temporaryDirectory, "fixture.json");
      const imagePath = path.join(temporaryDirectory, "frame.png");
      const preparedPath = path.join(temporaryDirectory, "prepared.json");
      await writeFile(fixturePath, JSON.stringify(fixture), { flag: "wx" });
      await writeFile(imagePath, image, { flag: "wx" });
      try {
        await runTransaction(async (tx) => {
          await tx.robot.create({ data: { id: robotId, code: `sender-${suffix}`, name: "AI sender fixture robot" } });
          await tx.camera.create({ data: { id: cameraId, robotId, code: `sender-${suffix}`, name: "AI sender fixture camera" } });
          // These production services share this transaction. The fixture always rolls back.
          t.mock.module(new URL("../../src/config/database.js", import.meta.url), {
            namedExports: { prisma: { $transaction: (callback) => callback(tx), detection: tx.detection } },
          });
          const detectionController = await import("../../src/controllers/detection.controller.js");
          const snapshotController = await import("../../src/controllers/snapshot.controller.js");
          const { getRobotAlert } = await import("../../src/services/detection.service.js");
          const { getRobotAlertSnapshot } = await import("../../src/services/snapshot.service.js");
          const requests = [], applicationErrors = [];
          const app = express();
          app.disable("x-powered-by");
          // This test-only fixture assertion is not the application's login/role design.
          app.use((request, response, next) => {
            if (request.get("Authorization") !== fixtureAuthorization) {
              return response.status(401).json({ error: { code: "TEST_FIXTURE_AUTH_REQUIRED" } });
            }
            const item = { path: request.path, status: null };
            requests.push(item);
            response.once("finish", () => { item.status = response.statusCode; });
            return next();
          });
          app.use(express.json({ limit: "3mb" }));
          app.post("/api/robots/:robotId/detections", detectionController.createRobotDetection);
          app.post("/api/robots/:robotId/detections/:detectionId/snapshot", snapshotController.createRobotDetectionSnapshot);
          app.use((error, request, response, next) => {
            applicationErrors.push(error);
            const status = Number.isInteger(error.status) ? error.status : 500;
            return response.status(status).json({ error: { code: "FIXTURE_REQUEST_ERROR" } });
          });
          server = await new Promise((resolve, reject) => {
            const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
            listener.once("error", reject);
          });
          const origin = `http://127.0.0.1:${server.address().port}`;
          const output = await runPython(python, ["-c", pythonFixture, fixturePath, imagePath, preparedPath, origin], children, t.signal);
          const { first, retry, outbox, restartOutcome, storedState, attempts } = JSON.parse(output);
          assert.equal(applicationErrors.length, 0, "The production controllers must accept the Python payload.");
          assert.deepEqual(outbox, { pending: 0, sent: 1, blocked: 0, total: 1 });
          assert.equal(restartOutcome, "idle", "A reopened outbox must not resend a confirmed event.");
          assert.equal(storedState, "sent");
          assert.equal(attempts, 1);
          assert.equal(first.detection_was_created, true);
          assert.equal(first.snapshot_was_created, true);
          assert.equal(retry.detection_was_created, false);
          assert.equal(retry.snapshot_was_created, false);
          storedDetectionId = first.detection_id; storedAlertId = first.alert_id; storedMediaId = first.snapshot_media_id;
          assert.equal(retry.detection_id, storedDetectionId);
          assert.equal(retry.alert_id, storedAlertId);
          assert.equal(retry.snapshot_media_id, storedMediaId);
          assert.notEqual(storedDetectionId, eventId, "Snapshot delivery uses the returned internal detection UUID.");
          assert.deepEqual(requests, [
            { path: `/api/robots/${robotId}/detections`, status: 201 },
            { path: `/api/robots/${robotId}/detections/${storedDetectionId}/snapshot`, status: 201 },
            { path: `/api/robots/${robotId}/detections`, status: 200 },
            { path: `/api/robots/${robotId}/detections/${storedDetectionId}/snapshot`, status: 200 },
          ]);
          assert.equal(await tx.detection.count({ where: { cameraId } }), 1);
          assert.equal(await tx.alert.count({ where: { detections: { some: { cameraId } } } }), 1);
          assert.equal(await tx.mediaAsset.count({ where: { cameraId } }), 1);
          assert.equal(await tx.aiModelVersion.count({ where: { modelName } }), 1);
          const detail = await getRobotAlert(robotId, storedAlertId);
          assert.equal(detail.alert.status, "pending");
          assert.equal(detail.alert.detection.publicId, `DET-${eventId}`);
          assert.equal(detail.alert.detection.confidence, 0.8968);
          assert.deepEqual(detail.alert.detection.gps, {
            latitude: 31.953949, longitude: 35.910635, altitudeM: 760.56, observedAt: stamp,
          });
          assert.equal(detail.alert.detection.model.name, modelName);
          assert.deepEqual(detail.alert.detection.boundingBox, boundingBox);
          assert.equal(detail.alert.media.id, storedMediaId);
          assert.equal(detail.alert.media.previewAvailable, true);
          assert.equal(detail.alert.media.widthPx, 80);
          assert.equal(detail.alert.media.heightPx, 60);
          assert.equal(detail.alert.media.contentBytes, undefined);
          assert.equal(detail.alert.media.storageKey, undefined);
          const snapshot = await getRobotAlertSnapshot(robotId, storedAlertId, { mediaId: storedMediaId });
          assert.equal(snapshot.mimeType, "image/png");
          assert.deepEqual(Buffer.from(snapshot.bytes), image);
          confirmed = true;
          await closeServer(server);
          throw rollback;
        }, { timeout: 45_000, isolationLevel: "ReadCommitted" });
        assert.fail("AI sender fixture transaction unexpectedly committed.");
      } catch (error) {
        if (error !== rollback) throw error;
      }
      assert.equal(confirmed, true);
      assert.equal(await prisma.robot.count({ where: { id: robotId } }), 0);
      assert.equal(await prisma.camera.count({ where: { id: cameraId } }), 0);
      assert.equal(await prisma.detection.count({ where: { id: storedDetectionId } }), 0);
      assert.equal(await prisma.alert.count({ where: { id: storedAlertId } }), 0);
      assert.equal(await prisma.mediaAsset.count({ where: { id: storedMediaId } }), 0);
      assert.equal(await prisma.aiModelVersion.count({ where: { modelName } }), 0);
    } finally {
      try {
        for (const child of children) child.kill();
        await closeServer(server);
        t.mock.restoreAll();
        if (temporaryDirectory) {
          const relative = path.relative(path.resolve(tmpdir()), path.resolve(temporaryDirectory));
          assert.ok(relative && !relative.startsWith("..") && !path.isAbsolute(relative), "Only the owned temporary directory can be deleted.");
          await rm(temporaryDirectory, { recursive: true, force: true });
        }
      } finally {
        await prisma?.$disconnect();
      }
    }
  });
