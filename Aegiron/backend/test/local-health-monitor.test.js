import assert from "node:assert/strict";
import { createServer } from "node:http";
import { EventEmitter } from "node:events";
import { performance } from "node:perf_hooks";
import { test } from "node:test";
import { createLocalHealthMonitor } from "../src/services/local-health-monitor.js";
import { createHttpHealthProbe, createDatabaseHealthProbe } from "../src/services/local-health-probes.js";
import { evaluateSubsystemHealth } from "../src/utils/subsystem-health.js";

const robotId = "00000000-0000-4000-8000-000000000001";
const managedRows = [
  { code: "backend-server", robotId: null, isActive: true },
  { code: "database", robotId: null, isActive: true },
];
const connectionString = "postgresql://fixture:fixture-secret@127.0.0.1:5432/fixture";
const healthy = (overrides = {}) => ({ state: "online", lastHeartbeatAt: new Date().toISOString(),
  latencyMs: 4, uptimeSeconds: 20, ...overrides });
const failed = () => healthy({ state: "offline", lastHeartbeatAt: null,
  uptimeSeconds: null, failureReason: "connection-failed" });
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
};

async function httpFixture(t, handler) {
  const server = createServer(handler);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  t.after(async () => {
    await new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections();
    });
  });
  return `http://127.0.0.1:${server.address().port}/api/health`;
}

function monitorFixture(overrides = {}) {
  const writes = [], warnings = [], queries = [];
  const prisma = overrides.prisma ?? {
    robot: { findFirst: async (query) => { queries.push(["robot", query]); return { id: robotId }; } },
    subsystem: { findMany: async (query) => { queries.push(["subsystem", query]); return managedRows; } },
  };
  prisma.$queryRaw ??= async (...arguments_) => { queries.push(["deadline", arguments_]); return []; };
  prisma.$transaction ??= async (callback, options) => {
    queries.push(["transaction", options]);
    return callback(prisma);
  };
  const monitor = createLocalHealthMonitor({ healthUrl: "http://127.0.0.1:1/api/health",
    connectionString, prisma, writeSnapshot: async (id, payload) => {
      writes.push({ id, payload });
      return { eventCount: 0 };
    }, logger: { warn: (...arguments_) => warnings.push(arguments_) },
    probes: { backend: async () => healthy(), database: async () => healthy() }, ...overrides });
  return { monitor, prisma, writes, warnings, queries };
}

test("HTTP probe makes a real GET and accepts the backend envelope with finite latency and process uptime", async (t) => {
  const requests = [];
  const healthUrl = await httpFixture(t, (request, response) => {
    requests.push({ method: request.method, path: request.url });
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ status: "ok", service: "aegiron-backend", uptimeSeconds: 999999 }));
  });
  const result = await createHttpHealthProbe({ healthUrl, timeoutMs: 500, slowAfterMs: 500,
    uptime: () => 123.9 })();
  assert.deepEqual(requests, [{ method: "GET", path: "/api/health" }]);
  assert.equal(result.state, "online");
  assert.ok(Number.isInteger(result.latencyMs) && result.latencyMs >= 0);
  assert.ok(Number.isFinite(Date.parse(result.lastHeartbeatAt)));
  assert.equal(result.uptimeSeconds, 123, "The process supplies uptime; an HTTP body cannot invent it.");
});

test("HTTP status and malformed or unrelated envelopes cannot claim online", async (t) => {
  const cases = [
    { name: "non-200", status: 503, body: { status: "ok", service: "aegiron-backend" } },
    { name: "invalid JSON", status: 200, body: "{" },
    { name: "wrong service", status: 200, body: { status: "ok", service: "another-service" } },
    { name: "wrong status", status: 200, body: { status: "error", service: "aegiron-backend" } },
    { name: "missing envelope", status: 200, body: {} },
  ];
  for (const fixture of cases) {
    await t.test(fixture.name, async (subtest) => {
      const healthUrl = await httpFixture(subtest, (_request, response) => {
        response.writeHead(fixture.status, { "content-type": "application/json" });
        response.end(typeof fixture.body === "string" ? fixture.body : JSON.stringify(fixture.body));
      });
      const result = await createHttpHealthProbe({ healthUrl, timeoutMs: 500, slowAfterMs: 500 })();
      assert.equal(result.state, "offline");
      assert.equal(result.lastHeartbeatAt, null);
      assert.equal(result.latencyMs, null);
    });
  }
});

test("HTTP deadline includes a stalled response body and closes the owned request", { timeout: 3000 }, async (t) => {
  const healthUrl = await httpFixture(t, (_request, response) => {
    response.writeHead(200, { "content-type": "application/json" });
    response.write('{"status":"ok",');
  });
  const startedAt = performance.now();
  const result = await createHttpHealthProbe({ healthUrl, timeoutMs: 60, slowAfterMs: 30 })();
  assert.equal(result.state, "offline");
  assert.equal(result.lastHeartbeatAt, null);
  assert.ok(performance.now() - startedAt < 1500, "The body must not outlive the probe deadline.");
});

test("an oversized HTTP envelope is rejected instead of retaining an unbounded health body", async (t) => {
  const healthUrl = await httpFixture(t, (_request, response) => {
    response.end(JSON.stringify({ status: "ok", service: "aegiron-backend", padding: "x".repeat(100_000) }));
  });
  const result = await createHttpHealthProbe({ healthUrl, timeoutMs: 500, slowAfterMs: 500 })();
  assert.equal(result.state, "offline");
  assert.equal(result.lastHeartbeatAt, null);
});

test("a successful slow HTTP probe is degraded and retains genuine heartbeat evidence", async (t) => {
  const healthUrl = await httpFixture(t, (_request, response) => {
    response.end(JSON.stringify({ status: "ok", service: "aegiron-backend" }));
  });
  const times = [10, 611];
  const result = await createHttpHealthProbe({ healthUrl, timeoutMs: 1000, slowAfterMs: 500,
    performanceNow: () => times.shift() ?? 611 })();
  assert.equal(result.state, "degraded");
  assert.equal(result.latencyMs, 601);
  assert.ok(Number.isFinite(Date.parse(result.lastHeartbeatAt)));
});

test("PostgreSQL adapter uses the same URL, bounds connect/query/server work, validates SELECT 1 and closes", async () => {
  const calls = [];
  let options;
  class Client {
    constructor(configuration) { options = configuration; }
    async connect() { calls.push("connect"); }
    async query(query) {
      calls.push(query);
      return { rows: [{ ok: 1, uptime_seconds: "42.75" }] };
    }
    async end() { calls.push("end"); }
  }
  const result = await createDatabaseHealthProbe({ connectionString, timeoutMs: 80,
    slowAfterMs: 500, ClientClass: Client })();
  assert.equal(options.connectionString, connectionString);
  assert.equal(options.connectionTimeoutMillis, 80);
  assert.equal(options.query_timeout, 80);
  assert.equal(options.statement_timeout, 80);
  assert.equal(calls[0], "connect");
  assert.match(calls[1].text, /SELECT\s+1\s+AS\s+ok/i);
  assert.match(calls[1].text, /pg_postmaster_start_time\(\)/i);
  assert.equal(calls[1].query_timeout, 80, "The query deadline cannot be overridden by URL parameters.");
  assert.equal(calls.at(-1), "end");
  assert.equal(result.state, "online");
  assert.equal(result.uptimeSeconds, 42);
  assert.ok(Number.isInteger(result.latencyMs) && result.latencyMs >= 0);
  assert.ok(Number.isFinite(Date.parse(result.lastHeartbeatAt)));
});

test("PostgreSQL cannot claim success from invalid query results and always releases its client", async (t) => {
  for (const row of [{ ok: 0, uptime_seconds: 12 }, { ok: 1, uptime_seconds: "NaN" }, { ok: 1, uptime_seconds: -1 }]) {
    let ended = 0;
    class Client {
      async connect() {}
      async query() { return { rows: [row] }; }
      async end() { ended += 1; }
    }
    const result = await createDatabaseHealthProbe({ connectionString, timeoutMs: 100,
      slowAfterMs: 500, ClientClass: Client })();
    assert.equal(result.state, "offline");
    assert.equal(result.lastHeartbeatAt, null);
    assert.equal(ended, 1);
  }
  await t.test("connection rejection does not disclose the connection string", async () => {
    let ended = 0;
    class Client {
      async connect() { throw new Error(`Cannot connect to ${connectionString}`); }
      async end() { ended += 1; }
    }
    const result = await createDatabaseHealthProbe({ connectionString, timeoutMs: 100,
      slowAfterMs: 500, ClientClass: Client })();
    assert.equal(result.state, "offline");
    assert.equal(ended, 1);
    assert.doesNotMatch(JSON.stringify(result), /fixture-secret|postgresql:/);
  });
  await t.test("a query rejection also releases the connected client", async () => {
    let ended = 0;
    class Client {
      async connect() {}
      async query() { throw new Error(`Query failed on ${connectionString}`); }
      async end() { ended += 1; }
    }
    const result = await createDatabaseHealthProbe({ connectionString, timeoutMs: 100,
      slowAfterMs: 500, ClientClass: Client })();
    assert.equal(result.state, "offline");
    assert.equal(ended, 1);
    assert.doesNotMatch(JSON.stringify(result), /fixture-secret|postgresql:/);
  });
});

test("PostgreSQL connect and query hangs are bounded independently of adapter cooperation", { timeout: 3000 }, async (t) => {
  for (const phase of ["connect", "query"]) {
    await t.test(phase, async () => {
      let ended = 0;
      class Client {
        async connect() { if (phase === "connect") await new Promise(() => {}); }
        async query() { await new Promise(() => {}); }
        async end() { ended += 1; }
      }
      const startedAt = performance.now();
      const result = await createDatabaseHealthProbe({ connectionString, timeoutMs: 50,
        slowAfterMs: 30, ClientClass: Client })();
      assert.equal(result.state, "offline");
      assert.equal(ended, 1);
      assert.ok(performance.now() - startedAt < 1200);
    });
  }
});

test("a PostgreSQL connection that completes after timeout cannot start a late query", { timeout: 3000 }, async () => {
  const connecting = deferred();
  let queryCalls = 0, destroyed = 0;
  class Client {
    connection = { stream: { destroy: () => { destroyed += 1; } } };
    async connect() { await connecting.promise; }
    async query() { queryCalls += 1; return { rows: [{ ok: 1, uptime_seconds: 10 }] }; }
    async end() {}
  }
  const result = await createDatabaseHealthProbe({ connectionString, timeoutMs: 40,
    slowAfterMs: 30, ClientClass: Client })();
  assert.equal(result.state, "offline");
  assert.ok(destroyed > 0);
  connecting.resolve();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(queryCalls, 0);
});

test("idle PostgreSQL errors are handled and client cleanup cannot hang the probe", { timeout: 3000 }, async (t) => {
  await t.test("idle client error is classified and cleaned up", async () => {
    let ended = 0;
    class Client extends EventEmitter {
      async connect() {}
      async query() {
        setImmediate(() => this.emit("error", new Error(`Connection lost on ${connectionString}`)));
        return new Promise(() => {});
      }
      async end() { ended += 1; }
    }
    const result = await createDatabaseHealthProbe({ connectionString, timeoutMs: 200,
      slowAfterMs: 100, ClientClass: Client })();
    assert.equal(result.state, "offline");
    assert.equal(ended, 1);
    assert.doesNotMatch(JSON.stringify(result), /fixture-secret|postgresql:/);
  });
  await t.test("hung end is bounded and destroys its owned socket", async () => {
    let destroyed = 0;
    class Client {
      connection = { stream: { destroy: () => { destroyed += 1; } } };
      async connect() {}
      async query() { return { rows: [{ ok: 1, uptime_seconds: 10 }] }; }
      async end() { return new Promise(() => {}); }
    }
    const startedAt = performance.now();
    const result = await createDatabaseHealthProbe({ connectionString, timeoutMs: 40,
      slowAfterMs: 100, ClientClass: Client })();
    assert.equal(result.state, "online");
    assert.ok(destroyed > 0);
    assert.ok(performance.now() - startedAt < 1200);
  });
});

test("one cycle delegates only active global backend/database evidence to the snapshot service", async () => {
  const fixture = monitorFixture();
  const result = await fixture.monitor.runCycle();
  assert.equal(result.status, "written");
  assert.equal(fixture.writes.length, 1);
  const { id, payload } = fixture.writes[0];
  assert.equal(id, robotId);
  assert.deepEqual(payload.subsystems.map((row) => row.code).sort(), ["backend-server", "database"]);
  assert.deepEqual(Object.keys(payload).sort(), ["checkedAt", "subsystems"], "Event decisions belong to the existing snapshot service.");
  assert.ok(payload.subsystems.every((row) => row.state === "online"));
  const lookup = fixture.queries.find(([kind]) => kind === "robot");
  const selected = fixture.queries.find(([kind]) => kind === "subsystem");
  assert.deepEqual(lookup[1].orderBy, [{ createdAt: "asc" }, { id: "asc" }]);
  assert.deepEqual(selected[1].where.code.in.slice().sort(), ["backend-server", "database"]);
  const transaction = fixture.queries.find(([kind]) => kind === "transaction");
  assert.deepEqual(transaction[1], { maxWait: 2000, timeout: 3000 });
  const deadline = fixture.queries.find(([kind]) => kind === "deadline");
  assert.match(deadline[1][0].join("?"), /set_config\('statement_timeout'/);
  assert.equal(deadline[1][1], "2000");
  await fixture.monitor.stop();
});

test("missing robots, missing globals, robot-owned rows and inactive globals never trigger seeding or partial writes", async (t) => {
  const cases = [
    { name: "no robot", robot: null, rows: managedRows },
    { name: "missing database", robot: { id: robotId }, rows: [managedRows[0]] },
    { name: "robot-owned database", robot: { id: robotId }, rows: [managedRows[0], { ...managedRows[1], robotId }] },
    { name: "inactive backend", robot: { id: robotId }, rows: [{ ...managedRows[0], isActive: false }, managedRows[1]] },
  ];
  for (const item of cases) {
    await t.test(item.name, async () => {
      const fixture = monitorFixture({ prisma: {
        robot: { findFirst: async () => item.robot }, subsystem: { findMany: async () => item.rows },
      } });
      assert.equal((await fixture.monitor.runCycle()).status, "seed-unavailable");
      assert.equal((await fixture.monitor.runCycle()).status, "seed-unavailable");
      assert.equal(fixture.writes.length, 0);
      assert.equal(fixture.warnings.length, 1, "An unchanged condition should not spam warnings.");
      await fixture.monitor.stop();
    });
  }
});

test("database outage skips persistence, existing evidence expires and recovery writes only a new check", async () => {
  let available = true, sequence = 0;
  const checks = [], base = Date.now();
  const fixture = monitorFixture({ now: () => new Date(base + sequence++ * 10), probes: {
    backend: async () => { checks.push("backend"); return healthy(); },
    database: async () => { checks.push("database"); return available ? healthy() : failed(); },
  } });
  await fixture.monitor.runCycle();
  const first = fixture.writes[0].payload;
  available = false;
  assert.equal((await fixture.monitor.runCycle()).status, "database-offline");
  const warningsAfterOutage = fixture.warnings.length;
  assert.ok(warningsAfterOutage > 0);
  assert.equal((await fixture.monitor.runCycle()).status, "database-offline");
  assert.equal(fixture.writes.length, 1);
  assert.equal(fixture.warnings.length, warningsAfterOutage, "The unchanged outage must not repeat its warnings.");
  assert.doesNotMatch(JSON.stringify(fixture.warnings), /fixture-secret|postgresql:/);
  const oldSample = { state: "ONLINE", checkedAt: new Date(first.checkedAt), lastHeartbeatAt: null };
  assert.equal(evaluateSubsystemHealth(oldSample, Date.parse(first.checkedAt) + 60_000).status, "no-data");
  available = true;
  assert.equal((await fixture.monitor.runCycle()).status, "written");
  assert.equal(fixture.writes.length, 2);
  assert.ok(Date.parse(fixture.writes[1].payload.checkedAt) > Date.parse(first.checkedAt));
  assert.equal(checks.filter((value) => value === "database").length, 4, "Recovery must issue a fresh database probe.");
  assert.deepEqual(fixture.writes[1].payload.subsystems.map((row) => row.state), ["online", "online"]);
  available = false;
  assert.equal((await fixture.monitor.runCycle()).status, "database-offline");
  assert.ok(fixture.warnings.length > warningsAfterOutage, "A new outage after recovery should warn again.");
  await fixture.monitor.stop();
});

test("snapshot failure is sanitized and recovery does not replay the failed cycle", async () => {
  let persist = false, checks = 0;
  const writes = [];
  const fixture = monitorFixture({ probes: {
    backend: async () => { checks += 1; return healthy(); }, database: async () => healthy(),
  }, writeSnapshot: async (_id, payload) => {
    if (!persist) throw new Error(`Snapshot failure on ${connectionString}`);
    writes.push(payload);
    return { eventCount: 0 };
  } });
  const failure = await fixture.monitor.runCycle();
  assert.equal(failure.status, "persistence-failed");
  assert.doesNotMatch(JSON.stringify([failure, fixture.warnings]), /fixture-secret|postgresql:/);
  persist = true;
  assert.equal((await fixture.monitor.runCycle()).status, "written");
  assert.equal(checks, 2);
  assert.equal(writes.length, 1);
  await fixture.monitor.stop();
});

test("timestamp conflicts are skipped without replacing evidence or inventing observation times", async () => {
  const base = Date.now(), heartbeat = new Date(base - 1000).toISOString();
  const clock = [base, base, base - 500, base + 500], attempts = [], written = [];
  let latest = -Infinity;
  const fixture = monitorFixture({ now: () => new Date(clock.shift() ?? base + 500), probes: {
    backend: async () => healthy({ lastHeartbeatAt: heartbeat }),
    database: async () => healthy({ lastHeartbeatAt: heartbeat }),
  }, writeSnapshot: async (_id, payload) => {
    const checkedAt = Date.parse(payload.checkedAt);
    attempts.push(payload);
    if (checkedAt <= latest) throw Object.assign(new Error("Snapshot timestamp conflict"), { status: 409 });
    latest = checkedAt;
    written.push(payload);
    return { eventCount: 0 };
  } });
  assert.equal((await fixture.monitor.runCycle()).status, "written");
  assert.equal((await fixture.monitor.runCycle()).status, "persistence-failed");
  assert.equal((await fixture.monitor.runCycle()).status, "persistence-failed");
  assert.equal((await fixture.monitor.runCycle()).status, "written");
  assert.deepEqual(attempts.map((payload) => Date.parse(payload.checkedAt)), [base, base, base - 500, base + 500]);
  assert.deepEqual(written.map((payload) => Date.parse(payload.checkedAt)), [base, base + 500]);
  assert.ok(attempts.every((payload) => payload.subsystems.every((row) => row.lastHeartbeatAt === heartbeat)),
    "The monitor must preserve the probe's actual heartbeat observation.");
  await fixture.monitor.stop();
});

test("a heartbeat later than a backward completion clock is rejected without fabricating an earlier heartbeat", async () => {
  const checkedAt = Date.now(), observedAt = new Date(checkedAt + 500).toISOString();
  const attempts = [];
  const fixture = monitorFixture({ now: () => new Date(checkedAt), probes: {
    backend: async () => healthy({ lastHeartbeatAt: observedAt }),
    database: async () => healthy({ lastHeartbeatAt: observedAt }),
  }, writeSnapshot: async (_id, payload) => {
    attempts.push(payload);
    // This is the production snapshot service's heartbeat/checkedAt validation boundary.
    if (payload.subsystems.some((row) => Date.parse(row.lastHeartbeatAt) > Date.parse(payload.checkedAt))) {
      throw Object.assign(new Error("lastHeartbeatAt cannot be after checkedAt"), { status: 400 });
    }
    return { eventCount: 0 };
  } });
  assert.equal((await fixture.monitor.runCycle()).status, "persistence-failed");
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0].checkedAt, new Date(checkedAt).toISOString());
  assert.ok(attempts[0].subsystems.every((row) => row.lastHeartbeatAt === observedAt));
  await fixture.monitor.stop();
});

test("start is idempotent and schedules the next cycle only after the current probe finishes", async () => {
  const pending = deferred(), entered = deferred(), timers = new Map();
  let timerId = 0, probeCalls = 0;
  const fixture = monitorFixture({ intervalMs: 20,
    setTimeoutFn: (callback, delay) => { const id = ++timerId; timers.set(id, { callback, delay }); return id; },
    clearTimeoutFn: (id) => timers.delete(id), probes: {
      backend: async () => { probeCalls += 1; entered.resolve(); return pending.promise; },
      database: async () => healthy(),
    } });
  fixture.monitor.start();
  fixture.monitor.start();
  await entered.promise;
  assert.equal(probeCalls, 1);
  assert.equal(timers.size, 0, "A probe slower than the interval must not overlap another cycle.");
  const concurrent = fixture.monitor.runCycle();
  pending.resolve(healthy());
  await concurrent;
  assert.equal(probeCalls, 1, "Concurrent requests for the current cycle are coalesced.");
  assert.equal(fixture.writes.length, 1);
  assert.equal(timers.size, 1);
  assert.equal([...timers.values()][0].delay, 20);
  await fixture.monitor.stop();
  await fixture.monitor.stop();
  assert.equal(timers.size, 0);
});

test("stop waits for an in-flight probe and suppresses its write; restart uses new evidence", async () => {
  const pending = deferred(), entered = deferred();
  let first = true, stopFinished = false;
  const fixture = monitorFixture({ intervalMs: 60_000, probes: {
    backend: async () => { if (first) { first = false; entered.resolve(); return pending.promise; } return healthy(); },
    database: async () => healthy(),
  } });
  fixture.monitor.start();
  await entered.promise;
  const stopping = fixture.monitor.stop().then(() => { stopFinished = true; });
  await Promise.resolve();
  assert.equal(stopFinished, false);
  pending.resolve(healthy());
  await stopping;
  assert.equal(fixture.writes.length, 0);
  assert.equal((await fixture.monitor.runCycle()).status, "stopped");
  fixture.monitor.start();
  await fixture.monitor.runCycle();
  assert.equal(fixture.writes.length, 1);
  await fixture.monitor.stop();
});
