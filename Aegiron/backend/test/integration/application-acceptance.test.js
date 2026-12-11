import "./require-owned-postgres.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import sharp from "sharp";
import { hashPassword } from "../../src/utils/password.js";

async function closeServer(server) {
  if (!server?.listening) return;
  await new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  });
}

// Only the database module is substituted. The actual app, parsers, login,
// password verification, cookie/session middleware and role guards run unchanged.
function withinTransaction(tx) {
  return new Proxy(tx, {
    get(target, property) {
      if (property === "$transaction") {
        return (callback) => {
          assert.equal(typeof callback, "function", "Production transactions must use the fixture connection.");
          return callback(tx);
        };
      }
      const value = Reflect.get(target, property);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

test("Production application acceptance: real login, HTTP guards and PostgreSQL writes leave no fixtures",
  { timeout: 90_000 }, async (t) => {
    const suffix = randomUUID().replaceAll("-", "").slice(0, 16);
    const robotId = randomUUID(), cameraId = randomUUID(), eventId = randomUUID();
    const modelName = `acceptance-${suffix}`;
    const deviceToken = randomBytes(32).toString("base64url");
    const deviceTokenHash = createHash("sha256").update(deviceToken).digest("hex");
    const subsystemIds = [randomUUID(), randomUUID()];
    const subsystemCodes = [`accept-sensor-${suffix}`, `accept-ai-${suffix}`];
    const roles = ["ROOT", "ADMIN", "OPERATOR", "VIEWER", "USER"];
    const users = Object.fromEntries([...roles, "TEMPORARY"].map((role) => [role, {
      id: randomUUID(), username: `accept-${role.toLowerCase()}-${suffix}`,
      role: role === "TEMPORARY" ? "VIEWER" : role,
    }]));
    const userIds = Object.values(users).map((user) => user.id);
    // Random credentials exist only in this process and the rollback transaction.
    // Neither environment credentials nor existing user password hashes are read.
    const password = `Acc#${randomBytes(24).toString("base64url")}`;
    const rollback = new Error("Intentional application acceptance fixture rollback");
    const monitorRunIds = [], telemetryIds = [];
    const requests = [], applicationErrors = [];
    const cookies = Object.create(null);
    let prisma, server, origin, fixtureComplete = false, transactionError;
    let detectionId, alertId, mediaId, reviewId;
    let stageFailure;

    async function request(path, { role, method = "GET", body, cookie, deviceToken, binary = false } = {}) {
      const headers = {};
      if (deviceToken !== undefined) headers["X-Device-Token"] = deviceToken;
      if (role) headers.Cookie = cookies[role];
      if (cookie !== undefined) headers.Cookie = cookie;
      if (body !== undefined) headers["Content-Type"] = "application/json";
      const response = await fetch(`${origin}${path}`, {
        method, headers, body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(8_000), redirect: "error",
      });
      requests.push({ method, path: path.split("?")[0], status: response.status });
      const data = binary ? Buffer.from(await response.arrayBuffer()) : await response.json();
      return { status: response.status, headers: response.headers, data };
    }
    async function expectStatus(expected, path, options) {
      const result = await request(path, options);
      assert.equal(result.status, expected, `${options?.method ?? "GET"} ${path.split("?")[0]} status`);
      return result;
    }
    async function login(role) {
      const { data, headers } = await expectStatus(200, "/api/auth/login", {
        method: "POST", body: { username: users[role].username, password },
      });
      const setCookie = headers.get("set-cookie");
      // Boolean assertions avoid printing a session token if cookie validation fails.
      assert.equal(typeof setCookie === "string" && setCookie.startsWith("aegiron_session="), true);
      assert.equal(/;\s*HttpOnly/i.test(setCookie), true);
      assert.equal(/;\s*SameSite=Strict/i.test(setCookie), true);
      assert.equal(/;\s*Path=\/api(?:;|$)/i.test(setCookie), true);
      cookies[role] = setCookie.split(";")[0];
      assert.equal(data.user.id, users[role].id);
      assert.equal(data.user.role, users[role].role.toLowerCase());
      assert.equal(data.user.mustChangePassword, role === "TEMPORARY");
      assert.equal(Object.hasOwn(data.user, "passwordHash"), false);
      const me = await expectStatus(200, "/api/auth/me", { role });
      assert.equal(me.data.user.id, users[role].id);
    }
    async function stage(name, callback) {
      await t.test(name, async () => {
        try { await callback(); }
        catch (error) { stageFailure = error; throw error; }
      });
      // Stop dependent stages after a failed assertion, while still verifying rollback.
      if (stageFailure) throw new Error("An acceptance stage failed; rolling back its fixtures.");
    }

    try {
      ({ prisma } = await import("../../src/config/database.js"));
      const runTransaction = prisma.$transaction.bind(prisma);
      const passwordHash = await hashPassword(password);
      // Expected production request errors are captured without logging arguments,
      // request bodies, database connection information or session credentials.
      t.mock.method(console, "error", (message, error) => {
        if (message === "Unhandled application error:") {
          applicationErrors.push({ status: Number.isInteger(error?.status) ? error.status : 500 });
        }
      });
      try {
        await runTransaction(async (tx) => {
          await tx.robot.create({ data: { id: robotId, code: `accept-${suffix}`, name: "Rollback acceptance robot", deviceTokenHash } });
          await tx.camera.create({ data: { id: cameraId, robotId, code: `accept-${suffix}`, name: "Unconfigured fixture camera" } });
          for (const [role, user] of Object.entries(users)) {
            await tx.user.create({ data: {
              ...user, passwordHash, displayName: `Acceptance ${role}`,
              mustChangePassword: role === "TEMPORARY", isActive: true,
            } });
          }
          for (let index = 0; index < subsystemIds.length; index++) {
            await tx.subsystem.create({ data: {
              id: subsystemIds[index], robotId, code: subsystemCodes[index],
              name: `Acceptance subsystem ${index}`, description: "Synthetic rollback-only observation",
              isCritical: true, displayOrder: index,
            } });
          }
          t.mock.module(new URL("../../src/config/database.js", import.meta.url), {
            namedExports: { prisma: withinTransaction(tx) },
          });
          const { app } = await import("../../src/app.js");
          server = await new Promise((resolve, reject) => {
            const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
            listener.once("error", reject);
          });
          origin = `http://127.0.0.1:${server.address().port}`;
          const base = `/api/robots/${robotId}`;
          const readPaths = ["/api/robots", `${base}/telemetry/latest`, `${base}/telemetry/history`,
            `${base}/telemetry/samples`, `${base}/system-status`, `${base}/system-status/heartbeat`,
            `${base}/cameras`, `${base}/alerts`, `${base}/slam/maps/latest`];

          await stage("Unauthenticated and invalid sessions return 401 through the actual app", async () => {
            const health = await expectStatus(200, "/api/health");
            assert.equal(health.data.status, "ok");
            assert.equal(health.headers.has("x-content-type-options"), true);
            for (const path of readPaths) {
              const result = await expectStatus(401, path);
              assert.equal(result.data.error.code, "UNAUTHORIZED");
            }
            for (const cookie of ["aegiron_session=malformed", `aegiron_session=${randomBytes(32).toString("base64url")}`]) {
              await expectStatus(401, "/api/auth/me", { cookie });
            }
            await expectStatus(401, `${base}/telemetry/samples`, { method: "POST", body: {} });
            await expectStatus(401, `${base}/slam/maps`, { method: "POST", body: {} });
            await expectStatus(401, `${base}/detections/${eventId}/snapshot`, { method: "POST", body: {} });
          });

          await stage("First-login cookie authenticates identity but protected reads and writes return 403", async () => {
            await login("TEMPORARY");
            for (const path of readPaths) {
              const result = await expectStatus(403, path, { role: "TEMPORARY" });
              assert.equal(result.data.error.code, "PASSWORD_CHANGE_REQUIRED");
            }
            const result = await expectStatus(403, `${base}/telemetry/samples`, {
              role: "TEMPORARY", method: "POST", body: {},
            });
            assert.equal(result.data.error.code, "PASSWORD_CHANGE_REQUIRED");
            await expectStatus(403, `${base}/slam/maps`, { role: "TEMPORARY", method: "POST", body: {} });
          });

          await stage("Existing role permissions apply to actual login cookies and all robot read routes", async () => {
            for (const role of roles) {
              await login(role);
              for (const path of readPaths) {
                await expectStatus(role === "USER" ? 403 : 200, path, { role });
              }
            }
            const robots = await expectStatus(200, "/api/robots", { role: "VIEWER" });
            assert.equal(robots.data.robots.some((robot) => robot.id === robotId), true);
            for (const role of ["OPERATOR", "VIEWER", "USER"]) {
              for (const path of [`${base}/telemetry/samples`, `${base}/system-status/snapshots`, `${base}/detections`, `${base}/slam/maps`]) {
                const result = await expectStatus(403, path, { role, method: "POST", body: {} });
                assert.equal(result.data.error.code, "FORBIDDEN");
              }
            }
            assert.equal(await tx.telemetrySample.count({ where: { robotId } }), 0);
            assert.equal(await tx.detection.count({ where: { cameraId } }), 0);
          });

          await stage("Device channel binds robot and source while operator sessions cannot spoof ESP32", async () => {
            const packet = { source: "esp32", messageId: `device-guard-${suffix}`,
              observedAt: new Date().toISOString(), data: { robotBattery: { percentage: 50 } } };
            await expectStatus(403, `${base}/telemetry/samples`, { role: "ADMIN", method: "POST", body: packet });
            await expectStatus(401, `${base}/telemetry/samples`, { deviceToken: randomBytes(32).toString("base64url"), method: "POST", body: packet });
            await expectStatus(403, `${base}/telemetry/samples`, { deviceToken, method: "POST", body: { ...packet, source: "ai-worker" } });
            await expectStatus(400, "/api/robots/invalid-id/telemetry/samples", { deviceToken, method: "POST", body: packet });
            await expectStatus(404, `/api/robots/${randomUUID()}/telemetry/samples`, { deviceToken, method: "POST", body: packet });
            assert.equal(await tx.telemetrySample.count({ where: { robotId } }), 0);
          });

          await stage("ESP and complete zero-object AI frames preserve zeroes, provenance, retry identity and paging", async () => {
            const espAt = new Date(Date.now() - 3_000).toISOString();
            const aiAt = new Date(Date.now() - 2_000).toISOString();
            const espPayload = { source: "esp32", messageId: `esp-${suffix}`, observedAt: espAt,
              data: { robotState: { currentMode: "standing", temperatureC: 0 },
                robotBattery: { percentage: 67.25 }, distanceSensors: { frontCm: 0 },
                gps: { satelliteCount: 0 } } };
            const aiPayload = { source: "ai-worker", messageId: `frame-${suffix}`, observedAt: aiAt,
              data: { ai: { inferenceEngine: "Acceptance ONNX", processingTimeMs: 0,
                objectsDetected: 0, inferenceLoadPercentage: 0 } } };
            const esp = await expectStatus(201, `${base}/telemetry/samples`, { deviceToken, method: "POST", body: espPayload });
            const ai = await expectStatus(201, `${base}/telemetry/samples`, { role: "ADMIN", method: "POST", body: aiPayload });
            telemetryIds.push(esp.data.telemetry.id, ai.data.telemetry.id);
            const deviceRetry = await expectStatus(200, `${base}/telemetry/samples`, { deviceToken, method: "POST", body: espPayload });
            assert.equal(deviceRetry.data.telemetry.id, esp.data.telemetry.id);
            await expectStatus(409, `${base}/telemetry/samples`, { deviceToken, method: "POST",
              body: { ...espPayload, data: { ...espPayload.data, distanceSensors: { frontCm: 1 } } } });
            const retry = await expectStatus(200, `${base}/telemetry/samples`, { role: "ADMIN", method: "POST", body: aiPayload });
            assert.deepEqual(retry.data.telemetry, ai.data.telemetry);
            await expectStatus(409, `${base}/telemetry/samples`, { role: "ADMIN", method: "POST",
              body: { ...aiPayload, data: { ai: { ...aiPayload.data.ai, processingTimeMs: 1 } } } });
            const latest = (await expectStatus(200, `${base}/telemetry/latest`, { role: "VIEWER" })).data;
            assert.deepEqual(latest.telemetry.robotState, { currentMode: "standing", temperatureC: 0 });
            assert.equal(latest.telemetry.robotBattery.percentage, 67.25);
            assert.equal(latest.telemetry.distanceSensors.frontCm, 0);
            assert.equal(latest.telemetry.gps.satelliteCount, 0);
            assert.deepEqual(latest.telemetry.ai, aiPayload.data.ai);
            for (const field of Object.keys(aiPayload.data.ai)) {
              assert.equal(latest.telemetry.fieldMetadata.ai[field].sampleId, ai.data.telemetry.id);
              assert.equal(latest.telemetry.fieldMetadata.ai[field].observedAt, aiAt);
              assert.equal(latest.telemetry.fieldMetadata.ai[field].isStale, false);
            }
            assert.equal(latest.telemetry.fieldMetadata.robotState.temperatureC.sampleId, esp.data.telemetry.id);
            const history = (await expectStatus(200, `${base}/telemetry/history?range=1h&rate=10`, { role: "OPERATOR" })).data;
            assert.equal(history.sourceSampleCount, 2);
            assert.equal(history.samples.some((sample) => sample.ai.processingTimeMs === 0 && sample.ai.objectsDetected === 0), true);
            const first = (await expectStatus(200, `${base}/telemetry/samples?pageSize=1`, { role: "VIEWER" })).data;
            assert.equal(first.totalCount, 2);
            assert.equal(first.samples[0].id, ai.data.telemetry.id);
            assert.equal(first.samples[0].robotState.currentMode, null);
            const late = await expectStatus(201, `${base}/telemetry/samples`, { role: "ADMIN", method: "POST", body: {
              source: "slam-laptop", messageId: `late-${suffix}`, observedAt: new Date(Date.now() - 500).toISOString(),
              data: { gps: { latitude: 31.95, longitude: 35.91 } },
            } });
            telemetryIds.push(late.data.telemetry.id);
            const second = (await expectStatus(200, `${base}/telemetry/samples?pageSize=1&page=2&snapshot=${encodeURIComponent(first.snapshot)}`,
              { role: "VIEWER" })).data;
            assert.equal(second.totalCount, 2);
            assert.equal(second.samples[0].id, esp.data.telemetry.id);
            const current = (await expectStatus(200, `${base}/telemetry/samples`, { role: "VIEWER" })).data;
            assert.equal(current.totalCount, 3);
            assert.equal(await tx.detection.count({ where: { cameraId } }), 0);
            const alerts = (await expectStatus(200, `${base}/alerts`, { role: "VIEWER" })).data;
            assert.equal(alerts.totalCount, 0, "Runtime inference metrics do not create detections or alerts.");
          });

          await stage("System snapshots keep current freshness separate from historical observations", async () => {
            const staleAt = new Date(Date.now() - 120_000).toISOString();
            const freshAt = new Date(Date.now() - 1_000).toISOString();
            for (const [index, checkedAt] of [[0, staleAt], [1, freshAt]]) {
              const body = { checkedAt, subsystems: [{ code: subsystemCodes[index], state: "online",
                lastHeartbeatAt: checkedAt, latencyMs: 0, uptimeSeconds: 0 }] };
              const saved = await expectStatus(201, `${base}/system-status/snapshots`, { role: "ADMIN", method: "POST", body });
              monitorRunIds.push(saved.data.snapshot.id);
              assert.equal(saved.data.snapshot.healthSampleCount, 1);
              const retry = await expectStatus(200, `${base}/system-status/snapshots`, { role: "ADMIN", method: "POST", body });
              assert.equal(retry.data.snapshot.id, saved.data.snapshot.id);
              assert.equal(retry.data.wasCreated, false);
            }
            const status = (await expectStatus(200, `${base}/system-status`, { role: "VIEWER" })).data;
            const stale = status.subsystems.find((row) => row.id === subsystemIds[0]);
            const fresh = status.subsystems.find((row) => row.id === subsystemIds[1]);
            assert.equal(stale.status, "no-data");
            assert.equal(stale.reportedStatus, "online");
            assert.equal(stale.isStale, true);
            assert.equal(fresh.status, "online");
            assert.equal(fresh.isStale, false);
            assert.equal(fresh.latencyMs, 0);
            assert.equal(fresh.uptimeSeconds, 0);
            const heartbeat = (await expectStatus(200, `${base}/system-status/heartbeat`, { role: "OPERATOR" })).data;
            assert.equal(heartbeat.bucketCount, 30);
            for (const id of subsystemIds) {
              const row = heartbeat.subsystems.find((subsystem) => subsystem.id === id);
              assert.equal(row.states.length, 30);
              assert.equal(row.states.filter((state) => state === "online").length, 1);
              assert.equal(row.states.filter((state) => state === "no-data").length, 29);
            }
          });

          await stage("Camera metadata is real while an unconfigured camera reports 503 without inventing video", async () => {
            const list = (await expectStatus(200, `${base}/cameras`, { role: "VIEWER" })).data;
            assert.deepEqual(list.cameras.map((camera) => camera.id), [cameraId]);
            const path = `${base}/cameras/${cameraId}/stream`;
            await expectStatus(401, path);
            await expectStatus(403, path, { role: "TEMPORARY" });
            const stream = await expectStatus(503, path, { role: "VIEWER" });
            assert.equal(stream.data.error.code, "CAMERA_STREAM_NOT_CONFIGURED");
            const missing = await expectStatus(404, `${base}/cameras/${randomUUID()}/stream`, { role: "ADMIN" });
            assert.equal(missing.data.error.code, "CAMERA_NOT_FOUND");
          });

          await stage("SLAM upload, larger JSON body, exact retry and delayed map preserve cells and pose under real guards", async () => {
            const mapPath = `${base}/slam/maps`;
            const initial = (await expectStatus(200, `${mapPath}/latest`, { role: "VIEWER" })).data;
            assert.equal(initial.map, null);
            const payload = { source: "slam-laptop", messageId: `map-${suffix}`,
              observedAt: new Date(Date.now() - 1_000).toISOString(),
              map: { frameId: "map", width: 2, height: 2, resolutionM: 0.1,
                origin: { xM: 0, yM: 0, yawRad: 0 }, cells: [0, 100, -1, 50] },
              robotPose: { xM: 0.05, yM: 0.05, yawRad: 0 } };
            const created = await expectStatus(201, mapPath, { role: "ADMIN", method: "POST", body: payload });
            const retry = await expectStatus(200, mapPath, { role: "ADMIN", method: "POST", body: payload });
            assert.deepEqual(retry.data.map, created.data.map);
            assert.equal(created.data.map.source, "slam-laptop");
            assert.deepEqual(created.data.map.cells, payload.map.cells);
            assert.deepEqual(created.data.map.origin, payload.map.origin);
            assert.deepEqual(created.data.map.robotPose, payload.robotPose);
            assert.equal(created.data.map.isStale, false);
            await expectStatus(409, mapPath, { role: "ADMIN", method: "POST", body: {
              ...payload, map: { ...payload.map, cells: [0, 100, -1, 51] },
            } });
            await expectStatus(400, mapPath, { role: "ADMIN", method: "POST", body: {
              ...payload, messageId: `invalid-map-${suffix}`, map: { ...payload.map, cells: [0, 100, -2, 50] },
            } });
            // This legitimate upload exceeds the ordinary app JSON limit of 100 KiB.
            // Its older observation must not displace the newer map merely by arriving later.
            const delayed = { ...payload, messageId: `delayed-map-${suffix}`,
              observedAt: new Date(Date.now() - 120_000).toISOString(), robotPose: null,
              map: { ...payload.map, width: 256, height: 128, cells: Array(256 * 128).fill(100) } };
            assert.equal(Buffer.byteLength(JSON.stringify(delayed)) > 100 * 1024, true);
            const large = await expectStatus(201, mapPath, { role: "ROOT", method: "POST", body: delayed });
            assert.equal(large.data.map.cells.length, 256 * 128);
            assert.equal(large.data.map.isStale, true);
            assert.equal(large.data.map.robotPose, null);
            for (const role of ["ROOT", "ADMIN", "OPERATOR", "VIEWER"]) {
              const latest = (await expectStatus(200, `${mapPath}/latest`, { role })).data;
              assert.equal(latest.map.id, created.data.map.id);
              assert.deepEqual(latest.map.cells, payload.map.cells);
              assert.equal(latest.freshness.staleAfterMs, 60_000);
            }
            assert.equal(await tx.slamMapSnapshot.count({ where: { robotId } }), 2);
            assert.equal(await tx.detection.count({ where: { cameraId } }), 0);
            assert.equal((await expectStatus(200, `${base}/alerts`, { role: "VIEWER" })).data.totalCount, 0);
          });

          await stage("Guarded detection, exact image evidence and review decision round trip through HTTP", async () => {
            const stamp = new Date(Date.now() - 500).toISOString();
            const detection = { detectionId: eventId, cameraId, model: { name: modelName, version: "rollback-only" },
              objectType: "synthetic-acceptance-object", confidence: 0.89675, severity: "caution", detectedAt: stamp,
              gps: { latitude: 31.9539494, longitude: 35.9106354, altitudeM: 760.555, observedAt: stamp } };
            const created = await expectStatus(201, `${base}/detections`, { role: "ADMIN", method: "POST", body: detection });
            detectionId = created.data.detection.id;
            alertId = created.data.detection.alert.id;
            const retry = await expectStatus(200, `${base}/detections`, { role: "ADMIN", method: "POST", body: detection });
            assert.equal(retry.data.detection.id, detectionId);
            assert.equal(retry.data.detection.alert.id, alertId);
            const image = await sharp({ create: { width: 80, height: 60, channels: 3,
              background: { r: 24, g: 100, b: 144 } } }).png().toBuffer();
            const boundingBox = { x: 0.25, y: 0.125, width: 0.5, height: 0.75 };
            const evidence = { mimeType: "image/png", dataBase64: image.toString("base64"), capturedAt: stamp, boundingBox };
            const snapshotPath = `${base}/detections/${detectionId}/snapshot`;
            await expectStatus(403, snapshotPath, { role: "VIEWER", method: "POST", body: evidence });
            const uploaded = await expectStatus(201, snapshotPath, { role: "ADMIN", method: "POST", body: evidence });
            mediaId = uploaded.data.media.id;
            const repeated = await expectStatus(200, snapshotPath, { role: "ADMIN", method: "POST", body: evidence });
            assert.equal(repeated.data.media.id, mediaId);
            const detailPath = `${base}/alerts/${alertId}`;
            const detail = (await expectStatus(200, detailPath, { role: "VIEWER" })).data.alert;
            assert.equal(detail.status, "pending");
            assert.equal(detail.detection.confidence, 0.8968);
            assert.deepEqual(detail.detection.boundingBox, boundingBox);
            assert.equal(detail.media.previewAvailable, true);
            assert.equal(Object.hasOwn(detail.media, "contentBytes"), false);
            const downloaded = await expectStatus(200, `${detailPath}/snapshot?mediaId=${mediaId}`, { role: "VIEWER", binary: true });
            assert.equal(downloaded.headers.get("content-type"), "image/png");
            assert.equal(downloaded.headers.get("cache-control"), "no-store");
            assert.deepEqual(downloaded.data, image);
            await expectStatus(403, `${detailPath}/reviews`, { role: "OPERATOR", method: "POST", body: {} });
            const started = await expectStatus(201, `${detailPath}/reviews`, { role: "ADMIN", method: "POST", body: {} });
            reviewId = started.data.review.id;
            assert.equal(started.data.alert.status, "under-review");
            const openedAgain = await expectStatus(200, `${detailPath}/reviews`, { role: "ADMIN", method: "POST", body: {} });
            assert.equal(openedAgain.data.review.id, reviewId);
            const decision = { notes: "قبول اصطناعي داخل معاملة ملغاة", decision: "verified" };
            const completed = await expectStatus(200, `${detailPath}/reviews/${reviewId}`, { role: "ADMIN", method: "PATCH", body: decision });
            assert.equal(completed.data.alert.status, "verified");
            assert.equal(completed.data.review.reviewerId, users.ADMIN.id);
            assert.equal(completed.data.review.completedAt !== null, true);
            await expectStatus(200, `${detailPath}/reviews/${reviewId}`, { role: "ADMIN", method: "PATCH", body: decision });
            const final = (await expectStatus(200, detailPath, { role: "VIEWER" })).data.alert;
            assert.equal(final.status, "verified");
            assert.equal(final.latestReview.id, reviewId);
            assert.equal(final.latestReview.notes, decision.notes);
            assert.equal(await tx.detection.count({ where: { cameraId } }), 1);
            assert.equal(await tx.mediaAsset.count({ where: { cameraId } }), 1);
            assert.equal(await tx.review.count({ where: { alertId } }), 1);
          });

          await stage("Logout revokes the real database session and its cookie stops authorizing access", async () => {
            await expectStatus(200, "/api/auth/logout", { role: "VIEWER", method: "POST" });
            await expectStatus(401, "/api/auth/me", { role: "VIEWER" });
            await expectStatus(401, `${base}/telemetry/latest`, { role: "VIEWER" });
            assert.equal(await tx.authSession.count({ where: { userId: users.VIEWER.id, revokedAt: { not: null } } }), 1);
            assert.equal(applicationErrors.some((error) => error.status >= 500), false,
              "No unexpected application error occurred.");
          });
          fixtureComplete = true;
          await closeServer(server);
          throw rollback;
        }, { timeout: 75_000, isolationLevel: "ReadCommitted" });
        transactionError = new Error("Acceptance fixture transaction unexpectedly committed.");
      } catch (error) {
        if (error !== rollback) transactionError = error;
      }
      await closeServer(server);
      t.mock.restoreAll();
      await t.test("Rollback removes fixture users, password hashes, sessions and every business record", async () => {
        const checks = [
          ["robots", prisma.robot, { id: robotId }],
          ["cameras", prisma.camera, { id: cameraId }],
          ["users", prisma.user, { id: { in: userIds } }],
          ["sessions", prisma.authSession, { userId: { in: userIds } }],
          ["telemetry", prisma.telemetrySample, { robotId }],
          ["SLAM maps", prisma.slamMapSnapshot, { robotId }],
          ["detections", prisma.detection, { cameraId }],
          ["alerts", prisma.alert, { publicId: `ALT-${eventId}` }],
          ["images", prisma.mediaAsset, { cameraId }],
          ["models", prisma.aiModelVersion, { modelName }],
          ["reviews", prisma.review, { reviewerId: { in: userIds } }],
          ["subsystems", prisma.subsystem, { id: { in: subsystemIds } }],
          ["health samples", prisma.subsystemHealthSample, { subsystemId: { in: subsystemIds } }],
          ["system events", prisma.systemEvent, { subsystemId: { in: subsystemIds } }],
          ["monitor runs", prisma.monitorRun, { id: { in: monitorRunIds } }],
        ];
        for (const [name, delegate, where] of checks) {
          assert.equal(await delegate.count({ where }), 0, `${name}: no acceptance fixture remains`);
        }
        assert.equal(await prisma.telemetrySample.count({ where: { id: { in: telemetryIds } } }), 0);
      });
      const statuses = Object.fromEntries([...new Set(requests.map((item) => item.status))].sort()
        .map((status) => [status, requests.filter((item) => item.status === status).length]));
      t.diagnostic(`Production HTTP requests: ${requests.length}; response counts: ${JSON.stringify(statuses)}; fixtures rolled back.`);
      if (transactionError) throw transactionError;
      assert.equal(fixtureComplete, true);
    } finally {
      await closeServer(server);
      t.mock.restoreAll();
      await prisma?.$disconnect();
    }
  });
