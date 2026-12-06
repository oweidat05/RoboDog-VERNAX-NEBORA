import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { createServer as createTcpServer, connect as connectTcp } from "node:net";
import { performance } from "node:perf_hooks";
import { test } from "node:test";
import pg from "pg";
import { prisma } from "../../src/config/database.js";
import { createLocalHealthMonitor } from "../../src/services/local-health-monitor.js";

test("PostgreSQL: actual local probes persist only the two global rows and snapshot-service transitions roll back", {
  timeout: 30_000,
}, async (t) => {
  const target = new URL(process.env.DATABASE_URL);
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(target.hostname)
    && target.pathname === "/aegiron_dev", "This rollback-only integration fixture requires the local aegiron_dev database.");
  const robotId = randomUUID(), deviceId = randomUUID(), suffix = randomUUID();
  const rollback = new Error("Intentional local monitor fixture rollback");
  const runTransaction = prisma.$transaction.bind(prisma);
  const writtenRunIds = [], warnings = [];
  let monitor, server, confirmed = false, fixtureError;

  try {
    try {
      await runTransaction(async (tx) => {
        // The early creation date exercises the monitor's deterministic first-existing-robot anchor.
        await tx.robot.create({ data: { id: robotId, code: `monitor-${suffix}`,
          name: "Local monitor rollback fixture", createdAt: new Date("1970-01-01T00:00:00Z") } });
        await tx.subsystem.create({ data: { id: deviceId, code: `device-${suffix}`, robotId,
          name: "Unmanaged fixture device", description: "Must receive no local monitor evidence" } });
        const globals = await tx.subsystem.findMany({ where: { code: { in: ["backend-server", "database"] } },
          select: { id: true, code: true, robotId: true, isActive: true } });
        assert.equal(globals.length, 2, "The existing global rows must be seeded before running this test.");
        assert.ok(globals.every((row) => row.robotId === null && row.isActive));
        const globalIds = globals.map((row) => row.id);
        const unrelatedFilter = { subsystemId: { notIn: globalIds } };
        const before = {
          samples: await tx.subsystemHealthSample.count({ where: unrelatedFilter }),
          events: await tx.systemEvent.count({ where: unrelatedFilter }),
          subsystems: await tx.subsystem.count(),
        };
        const latest = await tx.subsystemHealthSample.findFirst({ where: { subsystemId: { in: globalIds } },
          orderBy: { checkedAt: "desc" }, select: { checkedAt: true } });
        const base = Math.max(Date.now() + 100, (latest?.checkedAt.getTime() ?? 0) + 10);
        assert.ok(base < Date.now() + 4 * 60_000, "Fixture timestamps must stay within the service's allowed clock window.");

        // Production persistence stays inside this transaction; the pg health query remains a real separate connection.
        const transactionPrisma = { $transaction: (callback) => callback(tx), robot: tx.robot,
          subsystem: tx.subsystem, systemEvent: tx.systemEvent };
        t.mock.module(new URL("../../src/config/database.js", import.meta.url), {
          namedExports: { prisma: transactionPrisma },
        });
        const { createRobotSystemStatusSnapshot, getRobotSystemStatus } =
          await import("../../src/services/system-status.service.js");
        const baseline = await createRobotSystemStatusSnapshot(robotId, {
          checkedAt: new Date(base).toISOString(), subsystems: [
            { code: "backend-server", state: "offline", lastHeartbeatAt: null },
            { code: "database", state: "offline", lastHeartbeatAt: null },
          ],
        });
        writtenRunIds.push(baseline.snapshot.id);
        let healthyResponse = true, cycle = 0;
        server = createServer((request, response) => {
          assert.equal(request.method, "GET");
          assert.equal(request.url, "/api/health");
          response.writeHead(healthyResponse ? 200 : 503, { "content-type": "application/json" });
          response.end(JSON.stringify({ status: "ok", service: "aegiron-backend" }));
        });
        await new Promise((resolve, reject) => {
          server.once("error", reject);
          server.listen(0, "127.0.0.1", resolve);
        });
        const postgresBefore = await tx.$queryRaw`
          SELECT EXTRACT(EPOCH FROM (clock_timestamp() - pg_postmaster_start_time())) AS uptime_seconds
        `;
        monitor = createLocalHealthMonitor({
          healthUrl: `http://127.0.0.1:${server.address().port}/api/health`,
          connectionString: process.env.DATABASE_URL, prisma: transactionPrisma,
          timeoutMs: 2000, slowAfterMs: 2000, now: () => new Date(base + (++cycle) * 10),
          logger: { warn: (...arguments_) => warnings.push(arguments_) },
          writeSnapshot: async (anchor, payload) => {
            assert.equal(anchor, robotId, "Existing first robot is used without creating a monitor-owned robot.");
            const result = await createRobotSystemStatusSnapshot(anchor, payload);
            writtenRunIds.push(result.snapshot.id);
            return result;
          },
        });

        const recovered = await monitor.runCycle();
        assert.equal(recovered.status, "written");
        assert.equal(recovered.snapshot.snapshot.healthSampleCount, 2);
        assert.equal(recovered.snapshot.snapshot.eventCount, 2);
        const firstRows = await tx.subsystemHealthSample.findMany({
          where: { monitorRunId: recovered.snapshot.snapshot.id }, include: { subsystem: true } });
        assert.deepEqual(firstRows.map((row) => row.subsystem.code).sort(), ["backend-server", "database"]);
        assert.ok(firstRows.every((row) => row.state === "ONLINE" && row.lastHeartbeatAt !== null));
        assert.ok(firstRows.every((row) => Number.isInteger(row.latencyMs) && row.latencyMs >= 0));
        const databaseSample = firstRows.find((row) => row.subsystem.code === "database");
        const postgresAfter = await tx.$queryRaw`
          SELECT EXTRACT(EPOCH FROM (clock_timestamp() - pg_postmaster_start_time())) AS uptime_seconds
        `;
        assert.ok(databaseSample.uptimeSeconds >= Math.floor(Number(postgresBefore[0].uptime_seconds)) - 1);
        assert.ok(databaseSample.uptimeSeconds <= Math.ceil(Number(postgresAfter[0].uptime_seconds)) + 1,
          "Database uptime must come from the real PostgreSQL postmaster, not the fixture process.");
        assert.ok(firstRows.find((row) => row.subsystem.code === "backend-server").uptimeSeconds <= Math.ceil(process.uptime()));
        const firstEvents = await tx.systemEvent.findMany({ where: { monitorRunId: recovered.snapshot.snapshot.id },
          include: { subsystem: true } });
        assert.deepEqual(firstEvents.map((row) => [row.subsystem.code, row.type]).sort(),
          [["backend-server", "RECOVERY"], ["database", "RECOVERY"]]);

        healthyResponse = false;
        const offline = await monitor.runCycle();
        assert.equal(offline.status, "written", "A genuine HTTP failure can be persisted while PostgreSQL is reachable.");
        assert.equal(offline.snapshot.snapshot.eventCount, 1);
        const offlineEvents = await tx.systemEvent.findMany({ where: { monitorRunId: offline.snapshot.snapshot.id },
          include: { subsystem: true } });
        assert.deepEqual(offlineEvents.map((row) => [row.subsystem.code, row.type]), [["backend-server", "OFFLINE"]]);
        healthyResponse = true;
        const online = await monitor.runCycle();
        assert.equal(online.status, "written");
        assert.equal(online.snapshot.snapshot.eventCount, 1);
        const unchanged = await monitor.runCycle();
        assert.equal(unchanged.status, "written");
        assert.equal(unchanged.snapshot.snapshot.eventCount, 0, "Unchanged status produces no duplicate transition event.");
        const view = await getRobotSystemStatus(robotId);
        assert.equal(view.subsystems.find((row) => row.code === "backend-server").status, "online");
        assert.equal(view.subsystems.find((row) => row.code === "database").status, "online");
        assert.equal(view.subsystems.find((row) => row.id === deviceId).status, "no-data");
        assert.equal(await tx.subsystemHealthSample.count({ where: unrelatedFilter }), before.samples);
        assert.equal(await tx.systemEvent.count({ where: unrelatedFilter }), before.events);
        assert.equal(await tx.subsystem.count(), before.subsystems, "The monitor must not seed new rows.");
        assert.equal(await tx.subsystemHealthSample.count({ where: { monitorRunId: { in: writtenRunIds.slice(1) } } }), 8);
        assert.equal(warnings.length, 1, "The real HTTP failure should produce one changed-condition warning.");
        assert.doesNotMatch(JSON.stringify(warnings), /postgresql:|password|credential/i);
        confirmed = true;
        await monitor.stop();
        throw rollback;
      }, { timeout: 25_000, isolationLevel: "RepeatableRead" });
      assert.fail("Local monitor fixture transaction unexpectedly committed.");
    } catch (error) {
      if (error !== rollback) fixtureError = error;
    }
    // Verify cleanup even when an assertion above fails: samples and events cannot escape the fixture transaction.
    assert.equal(await prisma.robot.count({ where: { id: robotId } }), 0);
    assert.equal(await prisma.subsystem.count({ where: { id: deviceId } }), 0);
    assert.equal(await prisma.monitorRun.count({ where: { id: { in: writtenRunIds } } }), 0);
    assert.equal(await prisma.subsystemHealthSample.count({ where: { monitorRunId: { in: writtenRunIds } } }), 0);
    assert.equal(await prisma.systemEvent.count({ where: { monitorRunId: { in: writtenRunIds } } }), 0);
    if (fixtureError) throw fixtureError;
    assert.equal(confirmed, true);
  } finally {
    try {
      await monitor?.stop();
      if (server?.listening) await new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); });
      t.mock.restoreAll();
    } finally {
      await prisma.$disconnect();
    }
  }
});

test("PostgreSQL: a held snapshot advisory lock is cancelled by SQL timeout and a fresh check recovers", {
  timeout: 20_000,
}, async () => {
  const { createLocalHealthDatabase } = await import("../../src/config/local-health-database.js");
  const { createRobotSystemStatusSnapshot } = await import("../../src/services/system-status.service.js");
  const target = new URL(process.env.DATABASE_URL);
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(target.hostname)
    && target.pathname === "/aegiron_dev", "The held-lock fixture requires the local aegiron_dev database.");
  // The driver deadline is deliberately longer than the writer's SQL deadline.
  const scoped = createLocalHealthDatabase(process.env.DATABASE_URL, 2000);
  const holder = new pg.Client({ connectionString: process.env.DATABASE_URL,
    connectionTimeoutMillis: 2000, query_timeout: 2000, statement_timeout: 2000 });
  const robotId = randomUUID(), suffix = randomUUID(), runIds = [], attempted = [], warnings = [];
  const rollback = new Error("Intentional held-lock fixture rollback");
  let server, monitor, safetyTimer, fixtureError, confirmed = false;
  try {
    await holder.connect();
    await holder.query("BEGIN");
    await holder.query("SELECT pg_advisory_xact_lock(71401, 1)");
    let httpChecks = 0;
    server = createServer((_request, response) => {
      httpChecks += 1;
      response.end(JSON.stringify({ status: "ok", service: "aegiron-backend" }));
    });
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    try {
      await scoped.prisma.$transaction(async (tx) => {
        await tx.robot.create({ data: { id: robotId, code: `locked-${suffix}`,
          name: "Held-lock rollback fixture", createdAt: new Date("1970-01-01T00:00:00Z") } });
        const globals = await tx.subsystem.findMany({ where: { code: { in: ["backend-server", "database"] } },
          select: { id: true, robotId: true, isActive: true } });
        assert.equal(globals.length, 2);
        assert.ok(globals.every((row) => row.robotId === null && row.isActive));
        const globalIds = globals.map((row) => row.id);
        const latest = await tx.subsystemHealthSample.findFirst({ where: { subsystemId: { in: globalIds } },
          orderBy: { checkedAt: "desc" }, select: { checkedAt: true } });
        const base = Math.max(Date.now() + 100, (latest?.checkedAt.getTime() ?? 0) + 10);
        assert.ok(base < Date.now() + 4 * 60_000);
        let clock = 0;
        const facade = { $transaction: (callback) => callback(tx), robot: tx.robot, subsystem: tx.subsystem };
        const beforeRuns = await tx.monitorRun.count();
        const [{ pid }] = await tx.$queryRaw`SELECT pg_backend_pid() AS pid`;
        monitor = createLocalHealthMonitor({
          healthUrl: `http://127.0.0.1:${server.address().port}/api/health`,
          connectionString: process.env.DATABASE_URL, prisma: facade, timeoutMs: 2000, slowAfterMs: 2000,
          now: () => new Date(base + (++clock) * 10), logger: { warn: (...arguments_) => warnings.push(arguments_) },
          writeSnapshot: async (anchor, payload) => {
            attempted.push(payload);
            assert.equal(anchor, robotId);
            const result = await createRobotSystemStatusSnapshot(anchor, payload, {
              databaseClient: facade, statementTimeoutMs: 100,
            });
            runIds.push(result.snapshot.id);
            return result;
          },
        });
        // A cancelled statement aborts a PostgreSQL transaction. Savepoint recovery
        // retains the rollback-only fixture without pretending that query succeeded.
        await tx.$executeRawUnsafe("SAVEPOINT monitor_lock_attempt");
        // This owned-lock failsafe also makes a missing-timeout regression finish.
        safetyTimer = setTimeout(() => { void holder.query("ROLLBACK").catch(() => {}); }, 1500);
        const startedAt = performance.now();
        const blocked = await monitor.runCycle();
        const elapsed = performance.now() - startedAt;
        clearTimeout(safetyTimer);
        safetyTimer = undefined;
        assert.equal(blocked.status, "persistence-failed");
        assert.ok(elapsed < 1000, "SQL must cancel the lock wait before the 2 second driver deadline.");
        const activity = await holder.query("SELECT state, wait_event FROM pg_stat_activity WHERE pid = $1", [pid]);
        assert.equal(activity.rows[0].state, "idle in transaction (aborted)",
          "The server statement must actually finish, rather than leave an advisory wait running after a client timeout.");
        await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT monitor_lock_attempt");
        assert.equal(await tx.monitorRun.count(), beforeRuns, "A blocked writer must not create an incomplete monitor run.");
        assert.equal(runIds.length, 0);
        await holder.query("ROLLBACK");
        const recovered = await monitor.runCycle();
        assert.equal(recovered.status, "written");
        assert.equal(recovered.snapshot.snapshot.healthSampleCount, 2);
        assert.equal(httpChecks, 2, "The recovery must perform a new real HTTP check.");
        assert.ok(Date.parse(attempted[1].checkedAt) > Date.parse(attempted[0].checkedAt));
        assert.equal(await tx.subsystemHealthSample.count({ where: { monitorRunId: { in: runIds } } }), 2);
        assert.ok(warnings.length > 0);
        assert.doesNotMatch(JSON.stringify(warnings), /postgresql:|password|credential/i);
        confirmed = true;
        await monitor.stop();
        throw rollback;
      }, { maxWait: 2000, timeout: 12_000 });
      assert.fail("Held-lock fixture transaction unexpectedly committed.");
    } catch (error) {
      if (error !== rollback) fixtureError = error;
    }
    assert.equal(await scoped.prisma.robot.count({ where: { id: robotId } }), 0);
    assert.equal(await scoped.prisma.monitorRun.count({ where: { id: { in: runIds } } }), 0);
    assert.equal(await scoped.prisma.subsystemHealthSample.count({ where: { monitorRunId: { in: runIds } } }), 0);
    assert.equal(await scoped.prisma.systemEvent.count({ where: { monitorRunId: { in: runIds } } }), 0);
    if (fixtureError) throw fixtureError;
    assert.equal(confirmed, true);
  } finally {
    clearTimeout(safetyTimer);
    try {
      await holder.query("ROLLBACK").catch(() => {});
      await monitor?.stop();
      if (server?.listening) await new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); });
    } finally {
      await holder.end();
      await scoped.disconnect();
    }
  }
});

test("PostgreSQL: a read deadline closes the owned connection and the next real query reconnects", {
  timeout: 12_000,
}, async () => {
  const { createLocalHealthDatabase } = await import("../../src/config/local-health-database.js");
  const target = new URL(process.env.DATABASE_URL);
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(target.hostname)
    && target.pathname === "/aegiron_dev", "The read-deadline fixture only forwards to local aegiron_dev.");
  const links = new Set(), accepted = [];
  let withholdReplies = false, scoped;
  // Bytes are forwarded only between this owned loopback listener and the same
  // configured local PostgreSQL server; no payloads or credentials are logged.
  const proxy = createTcpServer((downstream) => {
    const upstream = connectTcp({ host: target.hostname.replace(/^\[|\]$/g, ""),
      port: Number(target.port || 5432) });
    const link = { downstream, upstream };
    links.add(link);
    accepted.push(link);
    downstream.pipe(upstream);
    upstream.on("data", (chunk) => { if (!withholdReplies) downstream.write(chunk); });
    downstream.on("error", () => upstream.destroy());
    upstream.on("error", () => downstream.destroy());
    downstream.on("close", () => { upstream.destroy(); links.delete(link); });
    upstream.on("close", () => { downstream.destroy(); links.delete(link); });
  });
  try {
    await new Promise((resolve, reject) => {
      proxy.once("error", reject);
      proxy.listen(0, "127.0.0.1", resolve);
    });
    const proxyUrl = new URL(target);
    proxyUrl.hostname = "127.0.0.1";
    proxyUrl.port = String(proxy.address().port);
    scoped = createLocalHealthDatabase(proxyUrl.toString(), 200);
    const initial = await scoped.prisma.$queryRaw`SELECT 1 AS ok`;
    assert.equal(initial[0].ok, 1);
    assert.equal(accepted.length, 1);
    const old = accepted[0];
    withholdReplies = true;
    const startedAt = performance.now();
    let rejected = false;
    await scoped.prisma.$queryRaw`SELECT 1 AS ok`.catch(() => { rejected = true; });
    assert.equal(rejected, true, "A completed server query with withheld replies must reach the client read deadline.");
    assert.ok(performance.now() - startedAt < 1000);
    await new Promise((resolve, reject) => {
      const deadline = setTimeout(() => reject(new Error("Timed-out monitor connection remained open.")), 1000);
      const complete = () => { clearTimeout(deadline); resolve(); };
      if (old.downstream.destroyed) complete();
      else old.downstream.once("close", complete);
    });
    withholdReplies = false;
    const recovered = await scoped.prisma.$queryRaw`SELECT 1 AS ok`;
    assert.equal(recovered[0].ok, 1);
    assert.equal(accepted.length, 2, "The timed-out pool connection must be replaced before the fresh query.");
    assert.notEqual(accepted[1].downstream, old.downstream);
  } finally {
    withholdReplies = false;
    for (const { downstream, upstream } of links) {
      downstream.destroy();
      upstream.destroy();
    }
    try {
      if (proxy.listening) await new Promise((resolve) => proxy.close(resolve));
    } finally {
      await scoped?.disconnect();
    }
  }
});
