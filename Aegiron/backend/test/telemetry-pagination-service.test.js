import assert from "node:assert/strict";
import test from "node:test";
import { Prisma } from "../generated/prisma/client.ts";
import { decodeTelemetrySnapshot } from "../src/utils/telemetry-pagination.js";

const NOW = Date.parse("2026-09-13T12:00:00.000Z");
const ROBOT_ID = "00000000-0000-4000-8000-000000000001";
const DECIMAL_FIELDS = [
  "robotBatteryPct",
  "robotBatteryVoltageV",
  "controllerBatteryPct",
  "controllerBatteryVoltageV",
  "rollDeg",
  "pitchDeg",
  "yawDeg",
  "communicationQualityPct",
  "aiInferenceLoadPct",
  "latitude",
  "longitude",
  "altitudeM",
  "ultrasonicFrontCm",
  "ultrasonicLeftCm",
  "ultrasonicRightCm",
  "ultrasonicRearCm",
];

function sample(id, ageMs, overrides = {}) {
  return {
    ...Object.fromEntries(DECIMAL_FIELDS.map((field) => [field, null])),
    gpsSatelliteCount: null,
    id,
    robotId: ROBOT_ID,
    observedAt: new Date(NOW - ageMs),
    receivedAt: new Date(NOW),
    robotBatteryPct: new Prisma.Decimal(80),
    ...overrides,
  };
}

function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

// This fake models append-only transactions and a shared writer/reader gate.
// It verifies service ordering and results; real PostgreSQL locking is separate.
function createDatabase(initialRows = []) {
  const database = {
    rows: [...initialRows],
    transactions: [],
    robotExists: true,
    afterInsert: null,
  };
  let nextId = Math.max(0, ...initialRows.map((row) => row.id)) + 1;
  let gate = Promise.resolve();

  database.prisma = {
    $transaction: async (callback, options) => {
      const record = { options, operations: [], committed: false };
      database.transactions.push(record);
      let releaseGate;
      let ownsGate = false;
      const staged = [];
      const repeatableRows = [...database.rows];
      const visibleRows = () => [
        ...(options.isolationLevel === "RepeatableRead"
          ? repeatableRows
          : database.rows),
        ...staged,
      ];
      const matchingRows = (where) =>
        visibleRows().filter(
          (row) =>
            row.robotId === where.robotId &&
            row.observedAt >= where.observedAt.gte &&
            row.observedAt < where.observedAt.lt &&
            row.id <= where.id.lte,
        );
      const transaction = {
        $queryRaw: async (strings, robotId) => {
          assert.match(strings.join("?"), /FROM "robots".*FOR NO KEY UPDATE/s);
          assert.equal(robotId, ROBOT_ID);
          record.operations.push("request-lock");
          const previous = gate;
          const current = deferred();
          gate = current.promise;
          await previous;
          releaseGate = current.resolve;
          ownsGate = true;
          record.operations.push("lock");
          return database.robotExists ? [{ id: ROBOT_ID }] : [];
        },
        robot: {
          findUnique: async ({ where }) => {
            record.operations.push("find-robot");
            return database.robotExists && where.id === ROBOT_ID
              ? { id: ROBOT_ID }
              : null;
          },
        },
        telemetrySample: {
          findFirst: async ({ where, orderBy }) => {
            assert.equal(
              ownsGate,
              true,
              "capture the maximum only after acquiring the gate",
            );
            assert.deepEqual(orderBy, { id: "desc" });
            record.operations.push("max-id");
            const rows = visibleRows().filter(
              (row) => row.robotId === where.robotId,
            );
            return rows.length
              ? { id: Math.max(...rows.map((row) => row.id)) }
              : null;
          },
          count: async ({ where }) => {
            record.operations.push("count");
            record.countWhere = where;
            return matchingRows(where).length;
          },
          findMany: async ({ where, orderBy, skip, take }) => {
            record.operations.push("list");
            assert.deepEqual(where, record.countWhere);
            assert.deepEqual(orderBy, [{ observedAt: "desc" }, { id: "desc" }]);
            return matchingRows(where)
              .sort(
                (left, right) =>
                  right.observedAt - left.observedAt || right.id - left.id,
              )
              .slice(skip, skip + take);
          },
          createMany: async ({ data, skipDuplicates }) => {
            assert.equal(
              ownsGate,
              true,
              "never allocate an ID before owning the robot gate",
            );
            assert.equal(skipDuplicates, true);
            record.operations.push("insert");
            const duplicate = visibleRows().some(
              (row) =>
                row.robotId === data.robotId &&
                row.source === data.source &&
                row.messageId === data.messageId,
            );
            if (duplicate) return { count: 0 };
            const created = sample(nextId++, 0, {
              ...data,
              receivedAt: new Date(),
            });
            staged.push(created);
            if (database.afterInsert) await database.afterInsert(created);
            return { count: 1 };
          },
          findUnique: async ({ where }) => {
            record.operations.push("read-insert");

            const key = where.robotId_source_messageId;

            return (
              visibleRows().find(
                (row) =>
                  row.robotId === key.robotId &&
                  row.source === key.source &&
                  row.messageId === key.messageId,
              ) ?? null
            );
          },
        },
      };

      try {
        const result = await callback(transaction);
        database.rows.push(...staged);
        record.committed = true;
        record.operations.push("commit");
        return result;
      } finally {
        releaseGate?.();
      }
    },
  };
  return database;
}

test("telemetry service freezes page membership and serializes snapshot creation with ingestion", async (t) => {
  let database;
  t.mock.module(new URL("../src/config/database.js", import.meta.url), {
    namedExports: {
      prisma: {
        $transaction: (...args) => database.prisma.$transaction(...args),
      },
    },
  });
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const { getRobotTelemetrySamples, createRobotTelemetrySample } =
    await import("../src/services/telemetry.service.js");

  await t.test(
    "newer and backdated arrivals cannot repeat or displace original rows",
    async () => {
      database = createDatabase([
        sample(1, 1000),
        sample(2, 2000),
        sample(3, 3000),
        sample(4, 4000),
      ]);
      const first = await getRobotTelemetrySamples(ROBOT_ID, "1h", "1", "2");
      assert.deepEqual(
        first.samples.map((row) => row.id),
        [1, 2],
      );
      assert.equal(first.totalCount, 4);
      assert.equal(first.totalPages, 2);
      assert.deepEqual(database.transactions[0].operations, [
        "request-lock",
        "lock",
        "max-id",
        "count",
        "list",
        "commit",
      ]);
      assert.equal(
        database.transactions[0].options.isolationLevel,
        "ReadCommitted",
      );

      await createRobotTelemetrySample(ROBOT_ID, {
        source: "esp32",
        messageId: "test-newer-arrival-1",
        observedAt: new Date(NOW - 500).toISOString(),
        data: {
          robotBattery: { percentage: 79 },
        },
      });
      await createRobotTelemetrySample(ROBOT_ID, {
        source: "esp32",
        messageId: "test-backdated-arrival-1",
        observedAt: new Date(NOW - 2500).toISOString(),
        data: {
          robotBattery: { percentage: 78 },
        },
      });
      const second = await getRobotTelemetrySamples(
        ROBOT_ID,
        "1h",
        "2",
        "2",
        first.snapshot,
      );
      assert.deepEqual(
        second.samples.map((row) => row.id),
        [3, 4],
      );
      assert.equal(second.totalCount, 4);
      assert.equal(second.snapshot, first.snapshot);
      assert.equal(second.windowEnd, first.windowEnd);
      assert.deepEqual(database.transactions.at(-1).operations, [
        "find-robot",
        "count",
        "list",
        "commit",
      ]);
      assert.equal(
        database.transactions.at(-1).options.isolationLevel,
        "RepeatableRead",
      );

      const resized = await getRobotTelemetrySamples(
        ROBOT_ID,
        "1h",
        "1",
        "3",
        first.snapshot,
      );
      assert.deepEqual(
        resized.samples.map((row) => row.id),
        [1, 2, 3],
      );
      const tail = await getRobotTelemetrySamples(
        ROBOT_ID,
        "1h",
        "2",
        "3",
        first.snapshot,
      );
      assert.deepEqual(
        tail.samples.map((row) => row.id),
        [4],
      );
      const fresh = await getRobotTelemetrySamples(ROBOT_ID, "1h", "1", "100");
      assert.deepEqual(
        fresh.samples.map((row) => row.id),
        [5, 1, 2, 6, 3, 4],
      );
      assert.equal(fresh.totalCount, 6);
    },
  );

  await t.test(
    "page two requires the first page snapshot before querying the database",
    async () => {
      database = createDatabase();
      await assert.rejects(
        getRobotTelemetrySamples(ROBOT_ID, "1h", "2", "50"),
        { status: 400 },
      );
      assert.equal(database.transactions.length, 0);
    },
  );

  await t.test(
    "an empty view stays empty while a refreshed first page shows arrivals",
    async () => {
      database = createDatabase();
      const empty = await getRobotTelemetrySamples(ROBOT_ID);
      assert.equal(
        decodeTelemetrySnapshot(empty.snapshot, {
          robotId: ROBOT_ID,
          range: "1h",
          nowMs: NOW,
        }).highWaterId,
        0,
      );
      await createRobotTelemetrySample(ROBOT_ID, {
        source: "esp32",
        messageId: "test-empty-view-1",
        observedAt: new Date(NOW - 1000).toISOString(),
        data: {
          distanceSensors: {
            frontCm: 50,
          },
        },
      });
      const retained = await getRobotTelemetrySamples(
        ROBOT_ID,
        "1h",
        "1",
        "50",
        empty.snapshot,
      );
      assert.deepEqual(retained.samples, []);
      assert.equal(retained.totalCount, 0);
      assert.equal(retained.totalPages, 0);
      assert.equal((await getRobotTelemetrySamples(ROBOT_ID)).totalCount, 1);
    },
  );

  await t.test(
    "the fixed time window does not drift forward between pages",
    async () => {
      database = createDatabase([
        sample(1, 1000),
        sample(2, 3_599_000),
        sample(3, 3_600_001),
      ]);
      const first = await getRobotTelemetrySamples(ROBOT_ID, "1h", "1", "1");
      t.mock.timers.setTime(NOW + 10 * 60 * 1000);
      try {
        const second = await getRobotTelemetrySamples(
          ROBOT_ID,
          "1h",
          "2",
          "1",
          first.snapshot,
        );
        assert.deepEqual(
          second.samples.map((row) => row.id),
          [2],
        );
        assert.equal(second.totalCount, 2);
        assert.equal(second.windowStart, first.windowStart);
        assert.equal(second.windowEnd, first.windowEnd);
      } finally {
        t.mock.timers.setTime(NOW);
      }
    },
  );

  await t.test(
    "a first page waits for an in-flight writer before capturing the boundary",
    async () => {
      database = createDatabase();
      const inserted = deferred();
      const allowCommit = deferred();
      database.afterInsert = async () => {
        inserted.resolve();
        await allowCommit.promise;
      };
      const write = createRobotTelemetrySample(ROBOT_ID, {
        source: "esp32",
        messageId: "test-concurrent-write-1",
        observedAt: new Date(NOW - 1000).toISOString(),
        data: {
          robotBattery: {
            percentage: 80,
          },
        },
      });
      await inserted.promise;
      const read = getRobotTelemetrySamples(ROBOT_ID);
      try {
        assert.deepEqual(database.transactions[1].operations, ["request-lock"]);
        assert.equal(
          database.rows.length,
          0,
          "the uncommitted insert is still private",
        );
      } finally {
        allowCommit.resolve();
      }
      const [created, first] = await Promise.all([write, read]);
      assert.equal(created.wasCreated, true);
      assert.deepEqual(
        first.samples.map((row) => row.id),
        [created.telemetry.id],
      );
      assert.equal(first.totalCount, 1);
      assert.equal(database.transactions[0].committed, true);
      assert.equal(
        decodeTelemetrySnapshot(first.snapshot, {
          robotId: ROBOT_ID,
          range: "1h",
          nowMs: NOW,
        }).highWaterId,
        created.telemetry.id,
      );
    },
  );

  await t.test(
    "writes lock before allocating IDs and preserve equivalent-retry semantics",
    async () => {
      database = createDatabase();
      const payload = {
        source: "esp32",
        messageId: "test-retry-1",
        observedAt: new Date(NOW - 1000).toISOString(),
        data: {
          distanceSensors: {
            frontCm: 81.254,
          },
        },
      };
      const first = await createRobotTelemetrySample(ROBOT_ID, payload);
      assert.equal(first.wasCreated, true);
      assert.equal(first.telemetry.distanceSensors.frontCm, 81.25);
      const retry = await createRobotTelemetrySample(ROBOT_ID, {
        ...payload,
        data: {
          distanceSensors: {
            frontCm: 81.25,
          },
        },
      });
      assert.equal(retry.wasCreated, false);
      assert.deepEqual(retry.telemetry, first.telemetry);
      assert.equal(database.rows.length, 1);
      for (const transaction of database.transactions) {
        assert.equal(transaction.options.isolationLevel, "ReadCommitted");
        assert.deepEqual(transaction.operations, [
          "request-lock",
          "lock",
          "insert",
          "read-insert",
          "commit",
        ]);
      }
      await assert.rejects(
        createRobotTelemetrySample(ROBOT_ID, {
          ...payload,
          data: {
            distanceSensors: {
              frontCm: 82,
            },
          },
        }),
        { status: 409 },
      );
      assert.equal(database.rows.length, 1);
      assert.equal(database.rows[0].ultrasonicFrontCm.toNumber(), 81.25);
      assert.equal(database.transactions.at(-1).committed, false);
    },
  );

  await t.test("message identities allow independent sources and same-time readings", async () => {
    database = createDatabase();
    const observedAt = new Date(NOW - 1000).toISOString();
    const espPayload = {
      source: "esp32",
      messageId: "shared-message-1",
      observedAt,
      data: { distanceSensors: { frontCm: 50 } },
    };
    const slamPayload = {
      source: "slam-laptop",
      messageId: "shared-message-1",
      observedAt,
      data: { gps: { latitude: 31.953949, longitude: 35.910635 } },
    };
    const aiPayload = {
      source: "ai-worker",
      messageId: "shared-message-1",
      observedAt,
      data: { ai: { inferenceLoadPercentage: 30 } },
    };
    const messages = [espPayload, slamPayload, aiPayload];
    const created = [];
    for (const payload of messages) {
      const result = await createRobotTelemetrySample(ROBOT_ID, payload);
      assert.equal(result.wasCreated, true);
      created.push(result);
    }
    assert.equal(new Set(created.map(result => result.telemetry.id)).size, 3);
    assert.equal(database.rows.length, 3);

    for (const [index, payload] of messages.entries()) {
      const retry = await createRobotTelemetrySample(ROBOT_ID, payload);
      assert.equal(retry.wasCreated, false);
      assert.deepEqual(retry.telemetry, created[index].telemetry);
    }
    assert.equal(database.rows.length, 3);

    const next = await createRobotTelemetrySample(ROBOT_ID, {
      ...espPayload,
      messageId: "shared-message-2",
    });
    assert.equal(next.wasCreated, true);
    assert.notEqual(next.telemetry.id, created[0].telemetry.id);
    assert.equal(database.rows.length, 4);
  });

  await t.test("reusing a message identity with a different observation time conflicts", async () => {
    database = createDatabase();
    const payload = {
      source: "esp32",
      messageId: "test-time-conflict-1",
      observedAt: new Date(NOW - 1000).toISOString(),
      data: { robotBattery: { percentage: 80 } },
    };
    await createRobotTelemetrySample(ROBOT_ID, payload);
    await assert.rejects(createRobotTelemetrySample(ROBOT_ID, {
      ...payload,
      observedAt: new Date(NOW - 2000).toISOString(),
    }), { status: 409 });
    assert.equal(database.rows.length, 1);
    assert.equal(database.rows[0].observedAt.toISOString(), payload.observedAt);
    assert.equal(database.transactions.at(-1).committed, false);
  });

  await t.test("invalid message envelopes are rejected before accessing persistence", async () => {
    database = createDatabase();
    const payload = {
      source: "esp32",
      messageId: "test-validation-1",
      observedAt: new Date(NOW - 1000).toISOString(),
      data: { distanceSensors: { frontCm: 50 } },
    };
    for (const source of [undefined, null, "", "legacy", "unknown"]) {
      await assert.rejects(createRobotTelemetrySample(ROBOT_ID, {
        ...payload, source,
      }), { status: 400 });
    }
    for (const messageId of [undefined, null, "", 123, "has spaces", "-invalid", "a".repeat(129)]) {
      await assert.rejects(createRobotTelemetrySample(ROBOT_ID, {
        ...payload, messageId,
      }), { status: 400 });
    }
    for (const data of [undefined, null, [], "invalid", {}, { distanceSensors: { frontCm: null } }]) {
      await assert.rejects(createRobotTelemetrySample(ROBOT_ID, {
        ...payload, data,
      }), { status: 400 });
    }
    assert.equal(database.transactions.length, 0);
    assert.equal(database.rows.length, 0);
  });

  await t.test(
    "a deleted robot returns 404 in both fresh and continued views",
    async () => {
      database = createDatabase();
      const first = await getRobotTelemetrySamples(ROBOT_ID);
      database.robotExists = false;
      await assert.rejects(getRobotTelemetrySamples(ROBOT_ID), { status: 404 });
      await assert.rejects(
        getRobotTelemetrySamples(ROBOT_ID, "1h", "2", "50", first.snapshot),
        { status: 404 },
      );
      await assert.rejects(
        createRobotTelemetrySample(ROBOT_ID, {
          source: "esp32",
          messageId: "test-missing-robot-1",
          observedAt: new Date(NOW - 1000).toISOString(),
          data: {
            robotBattery: {
              percentage: 80,
            },
          },
        }),
        { status: 404 },
      );
      assert.equal(database.rows.length, 0);
    },
  );
});
