import "./require-owned-postgres.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";

test("PostgreSQL SLAM snapshots preserve grid identity, chronology and pose; fixtures always roll back",
  { timeout: 30_000 }, async t => {
    const { prisma } = await import("../../src/config/database.js");
    const runTransaction = prisma.$transaction.bind(prisma);
    const robotId = randomUUID(), missingRobotId = randomUUID(), suffix = randomUUID();
    const clockRobotId = randomUUID();
    const rollback = new Error("Intentional SLAM fixture rollback");
    let confirmed = false;
    try {
      try {
        await runTransaction(async tx => {
          await tx.robot.create({ data: { id: robotId, code: `slam-${suffix}`, name: "SLAM fixture robot" } });
          t.mock.module(new URL("../../src/config/database.js", import.meta.url), {
            namedExports: { prisma: { robot: tx.robot, slamMapSnapshot: tx.slamMapSnapshot,
              $queryRaw: tx.$queryRaw.bind(tx),
              $transaction: callback => callback(tx) } },
          });
          const { createRobotSlamMap, getLatestRobotSlamMap, parseSlamMapPayload } =
            await import("../../src/services/slam-map.service.js");
          assert.equal((await getLatestRobotSlamMap(robotId)).map, null);
          const stamp = new Date(Date.now() - 500).toISOString();
          const payload = { source: "slam-laptop", messageId: `map-${suffix}`, observedAt: stamp,
            map: { frameId: "robot/map", width: 2, height: 2, resolutionM: 0.05,
              origin: { xM: -1, yM: 2, yawRad: Math.PI / 2 }, cells: [0, -1, 100, 25] },
            robotPose: { xM: -1.025, yM: 2.025, yawRad: 0 } };
          const first = await createRobotSlamMap(robotId, payload);
          assert.equal(first.wasCreated, true);
          assert.equal(first.map.isStale, false);
          assert.deepEqual(first.map.cells, payload.map.cells);
          assert.deepEqual(first.map.origin, payload.map.origin);
          assert.deepEqual(first.map.robotPose, payload.robotPose);
          const retry = await createRobotSlamMap(robotId, structuredClone(payload));
          assert.equal(retry.wasCreated, false);
          assert.deepEqual(retry.map, first.map);
          const changed = structuredClone(payload); changed.map.cells[0] = 1;
          await assert.rejects(createRobotSlamMap(robotId, changed), error => error.status === 409);
          for (const mutate of [p => { p.robotPose.yawRad = 0.1; }, p => { p.map.frameId = "odom"; },
            p => { p.map.resolutionM = 0.1; }, p => { p.observedAt = new Date(Date.parse(stamp) - 1).toISOString(); }]) {
            const update = structuredClone(payload); mutate(update);
            await assert.rejects(createRobotSlamMap(robotId, update), error => error.status === 409);
          }
          const older = structuredClone(payload); older.messageId += "-older";
          older.observedAt = new Date(Date.parse(stamp) - 70_000).toISOString();
          delete older.robotPose;
          const old = await createRobotSlamMap(robotId, older);
          assert.equal(old.map.isStale, true);
          assert.equal(old.map.robotPose, null);
          assert.equal((await getLatestRobotSlamMap(robotId)).map.id, first.map.id,
            "Late delivery of an older observation must not replace the newest map.");
          assert.equal(await tx.slamMapSnapshot.count({ where: { robotId } }), 2);
          const stored = await tx.slamMapSnapshot.findUnique({ where: { id: first.map.id } });
          assert.deepEqual([...stored.cellsBytes], [0, 255, 100, 25]);
          assert.equal(stored.observedAt.toISOString(), stamp);
          await assert.rejects(getLatestRobotSlamMap("not-a-uuid"), error => error.status === 400);
          await assert.rejects(getLatestRobotSlamMap(missingRobotId), error => error.status === 404);
          await assert.rejects(createRobotSlamMap(missingRobotId, payload), error => error.status === 404);

          await tx.robot.create({ data: { id: clockRobotId, code: `slam-clock-${suffix}`, name: "SLAM clock fixture" } });
          // PostgreSQL uses the transaction start for now(). Set arrival times
          // explicitly so the rollback-only test can model separate requests.
          const base = Date.now() - 5_000;
          const saveClockMap = (messageId, observedOffset, receivedOffset, id = randomUUID()) =>
            tx.slamMapSnapshot.create({ data: {
              ...parseSlamMapPayload({
                ...payload,
                messageId,
                observedAt: new Date(base + observedOffset).toISOString(),
              }),
              id,
              robotId: clockRobotId,
              receivedAt: new Date(base + receivedOffset),
            } });

          const stale = await saveClockMap("stale-clock", -72_000, -71_000);
          const staleRead = await getLatestRobotSlamMap(clockRobotId);
          assert.equal(staleRead.map.id, stale.id);
          assert.equal(staleRead.map.isStale, true);

          const [lowerId, higherId, correctedId] = Array.from({ length: 3 }, () => randomUUID()).sort();
          await saveClockMap("ahead-clock", 240_000, 0);
          const corrected = await saveClockMap("corrected-clock", 1_000, 1_100, correctedId);
          const latest = await getLatestRobotSlamMap(clockRobotId);
          assert.equal(latest.map.messageId, "corrected-clock", "A future device clock must not hide a corrected map.");
          assert.deepEqual(latest.map, {
            ...first.map,
            id: corrected.id,
            robotId: clockRobotId,
            messageId: corrected.messageId,
            observedAt: corrected.observedAt.toISOString(),
            receivedAt: corrected.receivedAt.toISOString(),
          });

          await saveClockMap("delayed-clock", -70_000, 2_000);
          assert.equal((await getLatestRobotSlamMap(clockRobotId)).map.id, corrected.id);
          const laterReceipt = await saveClockMap("receipt-tie", 1_000, 3_000, lowerId);
          assert.equal((await getLatestRobotSlamMap(clockRobotId)).map.id, laterReceipt.id);
          const higherUuid = await saveClockMap("id-tie", 1_000, 3_000, higherId);
          assert.equal((await getLatestRobotSlamMap(clockRobotId)).map.id, higherUuid.id);
          assert.equal((await getLatestRobotSlamMap(robotId)).map.id, first.map.id);

          confirmed = true;
          throw rollback;
        }, { timeout: 20_000, isolationLevel: "ReadCommitted" });
        assert.fail("SLAM fixture transaction unexpectedly committed.");
      } catch (error) { if (error !== rollback) throw error; }
      assert.equal(confirmed, true);
      assert.equal(await prisma.robot.count({ where: { id: { in: [robotId, clockRobotId] } } }), 0);
      assert.equal(await prisma.slamMapSnapshot.count({ where: { robotId: { in: [robotId, clockRobotId] } } }), 0);
    } finally { await prisma.$disconnect(); }
  });
