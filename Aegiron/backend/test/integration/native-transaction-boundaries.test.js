import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { setImmediate as nextTurn } from "node:timers/promises";
import { Client } from "pg";
import { prisma } from "../../src/config/database.js";
import { createRobotTelemetrySample } from "../../src/services/telemetry.service.js";
import { createRobotDetection } from "../../src/services/detection.service.js";
import { startRobotAlertReview, updateRobotAlertReview } from "../../src/services/alert-review.service.js";

// Explicit opt-in and server identity are required before any synthetic write.
// This file does not proxy $transaction: the actual services commit or roll back.
test("Native PostgreSQL: independent service transaction boundaries", {
  skip: process.env.AEGIRON_NATIVE_TRANSACTION_TESTS !== "1", timeout: 90_000,
}, async (t) => {
  const url = new URL(process.env.TEST_DATABASE_URL);
  assert.equal(process.env.DATABASE_URL, process.env.TEST_DATABASE_URL);
  assert.equal(url.hostname, "127.0.0.1");
  const expectedPort = Number(process.env.AEGIRON_PHASE6_PORT);
  assert.ok(expectedPort >= 10000 && expectedPort <= 65535 && expectedPort !== 5432);
  assert.equal(Number(url.port), expectedPort);
  assert.match(url.pathname, /^\/p5_[a-f0-9]{32}$/);
  assert.equal(url.username, "p5_native");
  const observer = new Client({ connectionString: url.href, application_name: "phase6-observer" });
  const blocker = new Client({ connectionString: url.href, application_name: "phase6-blocker" });
  const suffix = randomUUID();
  const robotId = randomUUID(), cameraId = randomUUID();
  const reviewers = [randomUUID(), randomUUID()];
  const modelName = `phase6-${suffix}`;
  const events = Array.from({ length: 4 }, () => randomUUID());
  const alertPublicIds = events.map((id) => `ALT-${id}`);
  const telemetryIds = [];
  const evidence = { connectionPids: [], lockBarriers: [], cases: [], cleanup: false };
  let blocked = false;
  let connectionIdentityVerified = false;
  const outstanding = [];
  const track = (operation) => { outstanding.push(operation); operation.catch(() => {}); return operation; };
  const observedAt = new Date(Date.now() - 1000).toISOString();
  const packet = (messageId, value = 0) => ({ source: "esp32", messageId, observedAt,
    data: { distanceSensors: { frontCm: value } } });
  const detection = (id) => ({ detectionId: id, cameraId,
    model: { name: modelName, version: "phase6-test" }, objectType: "synthetic-object",
    confidence: 0.75, severity: "caution", detectedAt: observedAt });
  const scalar = async (sql, params = []) => Number((await observer.query(sql, params)).rows[0].count);
  async function identity(client) {
    const row = (await client.query("SELECT pg_backend_pid() AS pid,current_user AS role,current_database() AS db,inet_server_port() AS port,host(inet_server_addr()) AS host,current_setting('cluster_name') AS cluster,system_identifier::text AS system FROM pg_control_system()")).rows[0];
    assert.equal(row.db, url.pathname.slice(1)); assert.equal(row.role, url.username);
    assert.equal(row.port, expectedPort); assert.equal(row.host, "127.0.0.1");
    assert.equal(row.system, process.env.AEGIRON_PHASE6_SYSTEM_IDENTIFIER);
    assert.equal(row.cluster, process.env.AEGIRON_PHASE6_CLUSTER_NAME);
    return row.pid;
  }
  async function hold(table, id) {
    await identity(blocker);
    await blocker.query("BEGIN"); blocked = true;
    // Fixed table choices, synthetic UUID parameters only.
    assert.ok(["robots", "alerts"].includes(table));
    await blocker.query(`SELECT id FROM "${table}" WHERE id=$1::uuid FOR UPDATE`, [id]);
  }
  async function waitForWaiters(blockerPid, count) {
    const deadline = Date.now() + 4000;
    for (;;) {
      const rows = (await observer.query("WITH RECURSIVE waiting AS (SELECT pid,wait_event_type,wait_event FROM pg_stat_activity WHERE datname=current_database() AND usename=current_user AND $1::integer=ANY(pg_blocking_pids(pid)) UNION SELECT a.pid,a.wait_event_type,a.wait_event FROM pg_stat_activity a JOIN waiting w ON w.pid=ANY(pg_blocking_pids(a.pid)) WHERE a.datname=current_database() AND a.usename=current_user) SELECT DISTINCT * FROM waiting", [blockerPid])).rows;
      if (rows.length >= count) {
        assert.equal(new Set(rows.map((r) => r.pid)).size, rows.length);
        assert.ok(rows.every((r) => r.pid !== blockerPid && r.wait_event_type === "Lock"));
        evidence.lockBarriers.push({ blockerPid, waiters: rows }); return rows;
      }
      assert.ok(Date.now() < deadline, "Actual independent PostgreSQL lock wait must be observed");
      await nextTurn();
    }
  }
  async function release() { if (blocked) { await blocker.query("ROLLBACK"); blocked = false; } }
  async function stage(name, callback) {
    let failure;
    await t.test(name, async () => {
      try { await callback(); }
      catch (error) { failure = error; throw error; }
      finally { await release(); }
    });
    if (failure) throw new Error("Native transaction stage failed; cleanup follows.", { cause: failure });
  }
  try {
    await observer.connect(); await blocker.connect();
    const observerPid = await identity(observer), blockerPid = await identity(blocker);
    assert.notEqual(observerPid, blockerPid); evidence.connectionPids.push(observerPid, blockerPid);
    const [serviceIdentity] = await prisma.$queryRawUnsafe("SELECT pg_backend_pid() AS pid,current_user AS role,current_database() AS db,inet_server_port() AS port,host(inet_server_addr()) AS host,current_setting('cluster_name') AS cluster,system_identifier::text AS system FROM pg_control_system()");
    assert.equal(serviceIdentity.db, url.pathname.slice(1)); assert.equal(serviceIdentity.role, url.username);
    assert.equal(serviceIdentity.port, expectedPort); assert.equal(serviceIdentity.host, "127.0.0.1");
    assert.equal(serviceIdentity.system, process.env.AEGIRON_PHASE6_SYSTEM_IDENTIFIER);
    assert.equal(serviceIdentity.cluster, process.env.AEGIRON_PHASE6_CLUSTER_NAME);
    assert.notEqual(serviceIdentity.pid, observerPid); assert.notEqual(serviceIdentity.pid, blockerPid);
    evidence.connectionPids.push(serviceIdentity.pid);
    connectionIdentityVerified = true;
    await prisma.robot.create({ data: { id: robotId, code: `phase6-${suffix}`, name: "Synthetic transaction robot" } });
    await prisma.camera.create({ data: { id: cameraId, robotId, code: `phase6-${suffix}`, name: "Synthetic metadata only" } });
    for (let i = 0; i < reviewers.length; i++) await prisma.user.create({ data: {
      id: reviewers[i], username: `phase6-${i}-${suffix}`, passwordHash: "not-a-login-hash",
      displayName: `Synthetic reviewer ${i}`, role: "ADMIN",
    } });

    await stage("uncommitted writes are invisible, commit becomes visible on another connection", async () => {
      await hold("robots", robotId);
      const msg = `commit-${suffix}`;
      await blocker.query("INSERT INTO telemetry_samples(robot_id,source,message_id,observed_at,ultrasonic_front_cm) VALUES($1,'esp32',$2,$3,0)", [robotId, msg, observedAt]);
      assert.equal(await scalar("SELECT count(*) FROM telemetry_samples WHERE robot_id=$1 AND message_id=$2", [robotId, msg]), 0);
      await blocker.query("COMMIT"); blocked = false;
      assert.equal(await scalar("SELECT count(*) FROM telemetry_samples WHERE robot_id=$1 AND message_id=$2", [robotId, msg]), 1);
      evidence.cases.push({ name: "independent-commit-visibility", committed: 1 });
    });

    await stage("real duplicate constraint aborts its transaction and rolls back earlier work", async () => {
      const msg = `rollback-${suffix}`;
      await blocker.query("BEGIN"); blocked = true;
      const sql = "INSERT INTO telemetry_samples(robot_id,source,message_id,observed_at,ultrasonic_front_cm) VALUES($1,'esp32',$2,$3,2)";
      await blocker.query(sql, [robotId, msg, observedAt]);
      await assert.rejects(blocker.query(sql, [robotId, msg, observedAt]), { code: "23505" });
      await assert.rejects(blocker.query("SELECT 1"), { code: "25P02" });
      await release();
      assert.equal(await scalar("SELECT count(*) FROM telemetry_samples WHERE robot_id=$1 AND message_id=$2", [robotId, msg]), 0);
      evidence.cases.push({ name: "constraint-rollback", remaining: 0 });
    });

    await stage("Telemetry service commits independently and concurrent retries preserve one row", async () => {
      await hold("robots", robotId);
      const payload = packet(`retry-${suffix}`, 0);
      const attempts = [createRobotTelemetrySample(robotId, payload), createRobotTelemetrySample(robotId, payload)].map(track);
      const pending = track(Promise.all(attempts));
      await waitForWaiters(blockerPid, 2);
      assert.equal(await scalar("SELECT count(*) FROM telemetry_samples WHERE robot_id=$1 AND message_id=$2", [robotId, payload.messageId]), 0);
      await release();
      const values = await pending;
      assert.equal(values.filter((v) => v.wasCreated).length, 1);
      assert.equal(values[0].telemetry.id, values[1].telemetry.id);
      telemetryIds.push(values[0].telemetry.id);
      assert.equal(await scalar("SELECT count(*) FROM telemetry_samples WHERE robot_id=$1 AND message_id=$2", [robotId, payload.messageId]), 1);
      await assert.rejects(createRobotTelemetrySample(robotId, packet(payload.messageId, 1)), { status: 409 });
      const row = (await observer.query("SELECT ultrasonic_front_cm FROM telemetry_samples WHERE id=$1", [values[0].telemetry.id])).rows[0];
      assert.equal(Number(row.ultrasonic_front_cm), 0);
      evidence.cases.push({ name: "telemetry-concurrent-retry", created: 1, duplicates: 1 });
    });

    await stage("canceling a locked service transaction leaves no write and a deliberate retry succeeds", async () => {
      await hold("robots", robotId);
      const payload = packet(`cancel-${suffix}`, 3);
      const pending = track(createRobotTelemetrySample(robotId, payload).then((value) => ({ value }), (error) => ({ error })));
      const [waiting] = await waitForWaiters(blockerPid, 1);
      assert.equal((await observer.query("SELECT pg_cancel_backend($1) AS canceled", [waiting.pid])).rows[0].canceled, true);
      const outcome = await pending;
      assert.ok(outcome.error, "Canceled service transaction must reject");
      await release();
      assert.equal(await scalar("SELECT count(*) FROM telemetry_samples WHERE robot_id=$1 AND message_id=$2", [robotId, payload.messageId]), 0);
      const retry = await createRobotTelemetrySample(robotId, payload);
      assert.equal(retry.wasCreated, true);
      evidence.cases.push({ name: "transaction-cancel-and-retry", canceledPid: waiting.pid, remainingBeforeRetry: 0 });
    });

    await stage("Detection unique conflict rolls back the model and leaves no orphan alert or detection", async () => {
      const id = events[0];
      const collision = await prisma.alert.create({ data: { publicId: `ALT-${id}`, severity: "CAUTION" } });
      await assert.rejects(createRobotDetection(robotId, detection(id)), { status: 409 });
      assert.equal(await scalar("SELECT count(*) FROM detections WHERE public_id=$1", [`DET-${id}`]), 0);
      assert.equal(await scalar("SELECT count(*) FROM ai_model_versions WHERE model_name=$1", [modelName]), 0);
      assert.equal(await scalar("SELECT count(*) FROM alerts WHERE id=$1", [collision.id]), 1);
      evidence.cases.push({ name: "detection-constraint-atomicity", models: 0, detections: 0, originalAlert: 1 });
    });

    let reviewAlert;
    await stage("concurrent Detection retries commit exactly one model, detection and alert", async () => {
      const payload = detection(events[1]);
      const attempts = [createRobotDetection(robotId, payload), createRobotDetection(robotId, payload)].map(track);
      const result = await Promise.all(attempts);
      assert.equal(result.filter((r) => r.wasCreated).length, 1);
      assert.equal(result[0].detection.id, result[1].detection.id);
      reviewAlert = result[0].detection.alert.id;
      assert.equal(await scalar("SELECT count(*) FROM detections WHERE public_id=$1", [`DET-${events[1]}`]), 1);
      assert.equal(await scalar("SELECT count(*) FROM alerts WHERE id=$1", [reviewAlert]), 1);
      assert.equal(await scalar("SELECT count(*) FROM ai_model_versions WHERE model_name=$1", [modelName]), 1);
      evidence.cases.push({ name: "detection-concurrent-retry", detection: 1, alert: 1, model: 1 });
    });

    await stage("independent competing reviewers serialize one open review and commit a consistent decision", async () => {
      await hold("alerts", reviewAlert);
      const pending = track(Promise.allSettled(reviewers.map((id) => startRobotAlertReview(robotId, reviewAlert, id, {}))));
      await waitForWaiters(blockerPid, 2); await release();
      const outcomes = await pending;
      const winner = outcomes.find((v) => v.status === "fulfilled").value;
      const rejected = outcomes.filter((v) => v.status === "rejected");
      assert.equal(rejected.length, 1); assert.equal(rejected[0].reason.status, 409);
      assert.equal(await scalar("SELECT count(*) FROM reviews WHERE alert_id=$1 AND completed_at IS NULL", [reviewAlert]), 1);
      const before = (await observer.query("SELECT status FROM alerts WHERE id=$1", [reviewAlert])).rows[0];
      assert.equal(before.status, "under_review");
      const payload = { notes: "Synthetic committed decision", decision: "verified" };
      const done = await updateRobotAlertReview(robotId, reviewAlert, winner.review.id, winner.review.reviewerId, payload);
      assert.equal(done.alert.status, "verified");
      const row = (await observer.query("SELECT a.status,r.decision,r.completed_at FROM alerts a JOIN reviews r ON r.alert_id=a.id WHERE a.id=$1", [reviewAlert])).rows[0];
      assert.equal(row.status, "verified"); assert.equal(row.decision, "verified"); assert.ok(row.completed_at);
      assert.deepEqual(await updateRobotAlertReview(robotId, reviewAlert, winner.review.id, winner.review.reviewerId, payload), done);
      assert.equal(await scalar("SELECT count(*) FROM reviews WHERE alert_id=$1", [reviewAlert]), 1);
      evidence.cases.push({ name: "review-transaction-consistency", openAfterCommit: 1, totalAfterDecisionRetry: 1 });
    });
  } finally {
    try {
      if (connectionIdentityVerified) {
        await release();
        await Promise.allSettled(outstanding);
        const alerts = await prisma.alert.findMany({ where: { publicId: { in: alertPublicIds } }, select: { id: true } });
        const ids = alerts.map((v) => v.id);
        await prisma.review.deleteMany({ where: { alertId: { in: ids } } });
        await prisma.detection.deleteMany({ where: { cameraId } });
        await prisma.alert.deleteMany({ where: { id: { in: ids } } });
        await prisma.aiModelVersion.deleteMany({ where: { modelName } });
        await prisma.telemetrySample.deleteMany({ where: { robotId } });
        await prisma.camera.deleteMany({ where: { id: cameraId } });
        await prisma.user.deleteMany({ where: { id: { in: reviewers } } });
        await prisma.robot.deleteMany({ where: { id: robotId } });
        assert.equal(await scalar("SELECT count(*) FROM robots WHERE id=$1", [robotId]), 0);
        evidence.cleanup = true;
      }
    } finally {
      await Promise.allSettled([observer.end(), blocker.end(), prisma.$disconnect()]);
      console.log("PHASE6_NATIVE_TRANSACTION_EVIDENCE=" + JSON.stringify(evidence));
    }
  }
});
