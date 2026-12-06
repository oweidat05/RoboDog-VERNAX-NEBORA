import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";

test("PostgreSQL SLAM snapshots preserve grid identity, chronology and pose; fixtures always roll back",
  { timeout: 30_000 }, async t => {
    const { prisma } = await import("../../src/config/database.js");
    const runTransaction = prisma.$transaction.bind(prisma);
    const robotId = randomUUID(), missingRobotId = randomUUID(), suffix = randomUUID();
    const rollback = new Error("Intentional SLAM fixture rollback");
    let confirmed = false;
    try {
      try {
        await runTransaction(async tx => {
          await tx.robot.create({ data: { id: robotId, code: `slam-${suffix}`, name: "SLAM fixture robot" } });
          t.mock.module(new URL("../../src/config/database.js", import.meta.url), {
            namedExports: { prisma: { robot: tx.robot, slamMapSnapshot: tx.slamMapSnapshot,
              $transaction: callback => callback(tx) } },
          });
          const { createRobotSlamMap, getLatestRobotSlamMap } = await import("../../src/services/slam-map.service.js");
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
          confirmed = true;
          throw rollback;
        }, { timeout: 20_000, isolationLevel: "ReadCommitted" });
        assert.fail("SLAM fixture transaction unexpectedly committed.");
      } catch (error) { if (error !== rollback) throw error; }
      assert.equal(confirmed, true);
      assert.equal(await prisma.robot.count({ where: { id: robotId } }), 0);
      assert.equal(await prisma.slamMapSnapshot.count({ where: { robotId } }), 0);
    } finally { await prisma.$disconnect(); }
  });
