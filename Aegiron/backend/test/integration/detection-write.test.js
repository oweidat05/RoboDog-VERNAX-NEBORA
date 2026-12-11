import "./require-owned-postgres.js";
import assert from "node:assert/strict";
import { test, after } from "node:test";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { prisma } from "../../src/config/database.js";

after(() => prisma.$disconnect());

test("PostgreSQL: detection, snapshot and review transitions work together and all fixtures roll back", { timeout: 25000 }, async (t) => {
  const runTransaction = prisma.$transaction.bind(prisma);
  const robotId = randomUUID(), cameraId = randomUUID(), detectionId = randomUUID();
  const otherRobotId = randomUUID(), reviewerId = randomUUID(), mediaId = randomUUID(), tagId = randomUUID();
  const otherReviewerId = randomUUID();
  const suffix = randomUUID();
  const rollback = new Error("Intentional test rollback");
  let verified = false;
  let snapshotMediaId;
  try {
    await runTransaction(async (tx) => {
      await tx.robot.create({ data: { id: robotId, code: `test-${suffix}`, name: "Rollback test robot" } });
      await tx.camera.create({ data: { id: cameraId, robotId, code: `test-${suffix}`, name: "Rollback test camera" } });
      // Keep the production service's operations inside this one rollback-only fixture.
      t.mock.module(new URL("../../src/config/database.js", import.meta.url), {
        namedExports: { prisma: { $transaction: (callback) => callback(tx), detection: tx.detection } },
      });
      const { createRobotDetection, getRobotAlerts, getRobotAlert } = await import("../../src/services/detection.service.js");
      const { startRobotAlertReview, updateRobotAlertReview } = await import("../../src/services/alert-review.service.js");
      const { createRobotDetectionSnapshot, getRobotAlertSnapshot } = await import("../../src/services/snapshot.service.js");
      const payload = { detectionId, cameraId, model: { name: `test-${suffix}`, version: "rollback-only" },
        objectType: "test-object", confidence: 0.89675, severity: "caution",
        detectedAt: new Date().toISOString(),
        gps: { latitude: 0, longitude: 0, altitudeM: 0, observedAt: new Date().toISOString() },
      };
      const first = await createRobotDetection(robotId, payload);
      assert.equal(first.wasCreated, true);
      assert.equal(first.detection.confidence, 0.8968);
      assert.equal(first.detection.alert.status, "pending");
      assert.equal(first.detection.gps.longitude, 0);
      const retry = await createRobotDetection(robotId, payload);
      assert.equal(retry.wasCreated, false);
      assert.deepEqual(retry.detection, first.detection);
      await assert.rejects(createRobotDetection(robotId, { ...payload, confidence: 0.1 }), { status: 409 });
      assert.equal(await tx.detection.count({ where: { cameraId } }), 1);
      assert.equal(await tx.alert.count({ where: { id: first.detection.alert.id } }), 1);
      const page = await getRobotAlerts(robotId, { pageSize: "1", status: "pending" });
      assert.equal(page.totalCount, 1);
      assert.equal(page.alerts[0].detection.id, first.detection.id);
      assert.equal(page.alerts[0].severity, "caution");
      assert.equal((await getRobotAlerts(robotId, { status: "verified" })).totalCount, 0);
      const filtered = await getRobotAlerts(robotId, { status: "verified" });
      assert.equal(filtered.summary.pending, 1, "filtering the table must not change shared counts");
      assert.equal((await getRobotAlerts(robotId, { confidence: "high", search: "TEST-OBJECT", range: "24h" })).totalCount, 1);
      assert.equal((await getRobotAlerts(robotId, { confidence: "medium" })).totalCount, 0);
      assert.equal((await getRobotAlerts(robotId, { search: "does-not-match" })).totalCount, 0);
      assert.equal((await getRobotAlerts(robotId, { search: `test-${suffix}` })).totalCount, 1);
      const detail = await getRobotAlert(robotId, first.detection.alert.id);
      assert.equal(detail.robot.code, `test-${suffix}`);
      assert.equal(detail.alert.detection.model.version, "rollback-only");
      assert.equal(detail.alert.detection.gps.latitude, 0);
      assert.equal(detail.alert.media, null); assert.equal(detail.alert.latestReview, null);
      assert.equal(detail.alert.detection.boundingBox, null);
      await tx.robot.create({ data: { id: otherRobotId, code: `other-${suffix}`, name: "Other fixture robot" } });
      await assert.rejects(getRobotAlert(otherRobotId, first.detection.alert.id), { status: 404 });
      await assert.rejects(getRobotAlert(robotId, randomUUID()), { status: 404 });
      const image = await sharp({ create: { width: 64, height: 48, channels: 3,
        background: { r: 12, g: 70, b: 120 } } }).png().toBuffer();
      const snapshotBody = { mimeType: "image/png", dataBase64: image.toString("base64"),
        capturedAt: payload.detectedAt, boundingBox: { x: 0.25, y: 0.125, width: 0.5, height: 0.75 } };
      await assert.rejects(createRobotDetectionSnapshot(otherRobotId, first.detection.id, snapshotBody), { status: 404 });
      const snapshot = await createRobotDetectionSnapshot(robotId, first.detection.id, snapshotBody);
      snapshotMediaId = snapshot.media.id;
      assert.equal(snapshot.wasCreated, true); assert.equal(snapshot.media.previewAvailable, true);
      assert.equal(snapshot.media.widthPx, 64); assert.equal(snapshot.media.heightPx, 48);
      const imageRetry = await createRobotDetectionSnapshot(robotId, first.detection.id, snapshotBody);
      assert.equal(imageRetry.wasCreated, false); assert.equal(imageRetry.media.id, snapshotMediaId);
      await assert.rejects(createRobotDetectionSnapshot(robotId, first.detection.id,
        { ...snapshotBody, boundingBox: { x: 0, y: 0, width: 1, height: 1 } }), { status: 409 });
      const storedImage = await getRobotAlertSnapshot(robotId, first.detection.alert.id, { mediaId: snapshotMediaId });
      assert.deepEqual(Buffer.from(storedImage.bytes), image);
      await assert.rejects(getRobotAlertSnapshot(otherRobotId, first.detection.alert.id, { mediaId: snapshotMediaId }), { status: 404 });
      await assert.rejects(getRobotAlertSnapshot(robotId, first.detection.alert.id, { mediaId: randomUUID() }), { status: 404 });
      const imageDetail = await getRobotAlert(robotId, first.detection.alert.id);
      assert.deepEqual(imageDetail.alert.detection.boundingBox, snapshotBody.boundingBox);
      assert.equal(imageDetail.alert.media.previewAvailable, true);
      assert.equal(imageDetail.alert.media.contentBytes, undefined);
      assert.equal(imageDetail.alert.media.storageKey, undefined);
      // Exercise the new PostgreSQL checks without aborting the outer fixture.
      await tx.$executeRaw`SAVEPOINT snapshot_check`;
      await assert.rejects(tx.mediaAsset.create({ data: { cameraId, storageKey: `invalid-${suffix}`,
        mimeType: "image/png", byteSize: 2, contentBytes: Buffer.from([1]), widthPx: 1, heightPx: 1,
        capturedAt: new Date(payload.detectedAt) } }), /media_assets_content_consistency_check/);
      await tx.$executeRaw`ROLLBACK TO SAVEPOINT snapshot_check`;
      await assert.rejects(tx.detection.update({ where: { id: first.detection.id },
        data: { boundingBox: { x: 0.9, y: 0, width: 0.5, height: 1 } } }), /detections_bounding_box_consistency_check/);
      await tx.$executeRaw`ROLLBACK TO SAVEPOINT snapshot_check`;
      await tx.$executeRaw`RELEASE SAVEPOINT snapshot_check`;
      await tx.user.create({ data: { id: reviewerId, username: `test-${suffix}`, passwordHash: "fixture-not-a-login", displayName: "Fixture reviewer", role: "ADMIN" } });
      await tx.user.create({ data: { id: otherReviewerId, username: `other-${suffix}`, passwordHash: "fixture-not-a-login", displayName: "Other fixture reviewer", role: "ADMIN" } });
      const alertId = first.detection.alert.id;
      await assert.rejects(startRobotAlertReview(otherRobotId, alertId, reviewerId, {}), { status: 404 });
      const started = await startRobotAlertReview(robotId, alertId, reviewerId, {});
      assert.equal(started.wasCreated, true); assert.equal(started.alert.status, "under-review");
      assert.equal(started.review.reviewerId, reviewerId); assert.equal(started.review.reviewer, "Fixture reviewer");
      const startRetry = await startRobotAlertReview(robotId, alertId, reviewerId, {});
      assert.equal(startRetry.wasCreated, false); assert.deepEqual(startRetry.review, started.review);
      await assert.rejects(startRobotAlertReview(robotId, alertId, otherReviewerId, {}), { status: 409 });
      assert.equal(await tx.review.count({ where: { alertId, completedAt: null } }), 1);
      const noteBody = { notes: "Recorded fixture notes" };
      const saved = await updateRobotAlertReview(robotId, alertId, started.review.id, reviewerId, noteBody);
      assert.equal(saved.review.completedAt, null); assert.equal(saved.review.notes, noteBody.notes);
      await assert.rejects(updateRobotAlertReview(robotId, alertId, started.review.id, otherReviewerId, noteBody), { status: 409 });
      await assert.rejects(updateRobotAlertReview(robotId, alertId, randomUUID(), reviewerId, noteBody), { status: 404 });
      const finalBody = { ...noteBody, decision: "verified" };
      const completed = await updateRobotAlertReview(robotId, alertId, started.review.id, reviewerId, finalBody);
      assert.equal(completed.alert.status, "verified"); assert.equal(completed.review.decision, "verified");
      assert.ok(completed.review.completedAt);
      assert.deepEqual(await updateRobotAlertReview(robotId, alertId, started.review.id, reviewerId, finalBody), completed);
      await assert.rejects(updateRobotAlertReview(robotId, alertId, started.review.id, reviewerId, { ...finalBody, notes: "Changed" }), { status: 409 });
      await assert.rejects(startRobotAlertReview(robotId, alertId, reviewerId, {}), { status: 409 });
      assert.equal(await tx.review.count({ where: { alertId } }), 1);
      assert.equal(await tx.review.count({ where: { alertId, completedAt: null } }), 0);
      const finalSummary = (await getRobotAlerts(robotId)).summary;
      assert.equal(finalSummary.pending, 0); assert.equal(finalSummary["under-review"], 0); assert.equal(finalSummary.verified, 1);
      const finalRetry = await createRobotDetectionSnapshot(robotId, first.detection.id, snapshotBody);
      assert.equal(finalRetry.wasCreated, false); assert.equal(finalRetry.media.id, snapshotMediaId);
      await tx.mediaAsset.create({ data: { id: mediaId, cameraId, storageKey: `private-test/${suffix}`, mimeType: "image/jpeg", byteSize: 512, widthPx: 640, heightPx: 480, capturedAt: new Date(payload.detectedAt) } });
      const legacy = await createRobotDetection(robotId, { ...payload, detectionId: randomUUID() });
      await tx.detection.update({ where: { id: legacy.detection.id }, data: { sourceFrameId: mediaId } });
      const legacyDetail = await getRobotAlert(robotId, legacy.detection.alert.id);
      assert.equal(legacyDetail.alert.media.previewAvailable, false);
      await assert.rejects(getRobotAlertSnapshot(robotId, legacy.detection.alert.id, { mediaId }), { status: 404 });
      await tx.tag.create({ data: { id: tagId, key: `test-${suffix}`, name: "Fixture tag" } });
      await tx.alertTag.create({ data: { alertId: first.detection.alert.id, tagId } });
      const reviewed = await getRobotAlert(robotId, first.detection.alert.id);
      assert.equal(reviewed.alert.status, "verified");
      assert.equal(reviewed.alert.latestReview.reviewer, "Fixture reviewer");
      assert.equal(reviewed.alert.latestReview.id, started.review.id);
      assert.equal(reviewed.alert.latestReview.reviewerId, reviewerId);
      assert.equal(reviewed.alert.latestReview.notes, "Recorded fixture notes");
      assert.equal(reviewed.alert.media.widthPx, 64);
      assert.equal(reviewed.alert.media.storageKey, undefined);
      assert.equal(reviewed.alert.tags[0].name, "Fixture tag");
      verified = true;
      throw rollback;
    }, { timeout: 20000, isolationLevel: "ReadCommitted" });
    assert.fail("Fixture transaction unexpectedly committed");
  } catch (error) {
    if (error !== rollback) throw error;
  } finally {
    t.mock.restoreAll();
  }
  assert.equal(verified, true);
  assert.equal(await prisma.robot.count({ where: { id: robotId } }), 0);
  assert.equal(await prisma.camera.count({ where: { id: cameraId } }), 0);
  assert.equal(await prisma.detection.count({ where: { publicId: `DET-${detectionId}` } }), 0);
  assert.equal(await prisma.alert.count({ where: { publicId: `ALT-${detectionId}` } }), 0);
  assert.equal(await prisma.aiModelVersion.count({ where: { modelName: `test-${suffix}` } }), 0);
  assert.equal(await prisma.robot.count({ where: { id: otherRobotId } }), 0);
  assert.equal(await prisma.user.count({ where: { id: reviewerId } }), 0);
  assert.equal(await prisma.user.count({ where: { id: otherReviewerId } }), 0);
  assert.equal(await prisma.review.count({ where: { reviewerId: { in: [reviewerId, otherReviewerId] } } }), 0);
  assert.equal(await prisma.mediaAsset.count({ where: { id: mediaId } }), 0);
  assert.equal(await prisma.mediaAsset.count({ where: { id: snapshotMediaId } }), 0);
  assert.equal(await prisma.tag.count({ where: { id: tagId } }), 0);
});
