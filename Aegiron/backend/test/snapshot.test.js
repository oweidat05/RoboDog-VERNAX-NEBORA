import assert from "node:assert/strict";
import { test, beforeEach, mock } from "node:test";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { Prisma } from "../generated/prisma/client.ts";

const ROBOT = "00000000-0000-4000-8000-000000000001";
const DETECTION = "00000000-0000-4000-8000-000000000002";
const ALERT = "00000000-0000-4000-8000-000000000003";
const CAMERA = "00000000-0000-4000-8000-000000000004";
const OTHER = "00000000-0000-4000-8000-000000000005";
const TIME = "2026-09-10T10:00:00.000Z";
const image = await sharp({ create: { width: 64, height: 48, channels: 3, background: "red" } }).png().toBuffer();
  const jpeg = await sharp(image).jpeg().toBuffer();
const box = { x: 0.1, y: 0.2, width: 0.3, height: 0.4 };
const payload = (bytes = image, mimeType = "image/png") => ({ mimeType, dataBase64: bytes.toString("base64"), capturedAt: TIME, boundingBox: box });
let state, transactions, locks, options, lockTail, mediaFailure, attachFailure;
function findDetection(current, where) {
  const row = current.detection;
  return (where.id === undefined || where.id === row.id)
    && (where.alertId === undefined || (typeof where.alertId === "object" ? row.alertId !== null : where.alertId === row.alertId))
    && where.camera.robotId === row.robotId && row.isPrimary === where.isPrimary
    && (where.sourceFrameId === undefined || where.sourceFrameId === row.sourceFrameId)
    ? { ...row, sourceFrame: row.sourceFrameId ? current.media.get(row.sourceFrameId) ?? null : null } : null;
}
const db = {
  detection: { findFirst: async ({ where }) => findDetection(state, where) },
  $transaction: async (callback, value) => {
    transactions++; options = value;
    let working, release, detectionLocked = false;
    const current = () => working ?? state;
    const tx = {
      $queryRaw: async (strings, id) => {
        const sql = strings.join("?");
        assert.ok(sql.includes("FOR UPDATE"));
        if (sql.includes('FROM "alerts"')) {
          assert.equal(id, ALERT); assert.equal(working, undefined, "alert must be locked first");
          const previous = lockTail;
          lockTail = new Promise((resolve) => { release = resolve; });
          await previous; working = structuredClone(state); locks++;
        } else {
          assert.ok(sql.includes('FROM "detections"')); assert.equal(id, DETECTION);
          assert.ok(working, "detection lock must follow the alert lock"); detectionLocked = true;
        }
        return [{ id }];
      },
      detection: {
        findFirst: async ({ where }) => findDetection(current(), where),
        update: async ({ where, data }) => {
          assert.equal(where.id, DETECTION); assert.ok(detectionLocked);
          Object.assign(working.detection, data, { boundingBox: data.boundingBox === Prisma.DbNull ? null : data.boundingBox });
          if (attachFailure) throw attachFailure;
          return { id: where.id };
        },
      },
      mediaAsset: { create: async ({ data }) => {
        assert.ok(detectionLocked);
        const media = { id: randomUUID(), ...data };
        working.media.set(media.id, media);
        if (mediaFailure) throw mediaFailure;
        return media;
      } },
    };
    try { const result = await callback(tx); if (working) state = working; return result; }
    finally { release?.(); }
  },
};
mock.module(new URL("../src/config/database.js", import.meta.url), { namedExports: { prisma: db } });
const { createRobotDetectionSnapshot, getRobotAlertSnapshot, MAX_SNAPSHOT_BYTES } = await import("../src/services/snapshot.service.js");
const controller = await import("../src/controllers/snapshot.controller.js");
beforeEach(() => {
  state = { detection: { id: DETECTION, cameraId: CAMERA, robotId: ROBOT, alertId: ALERT,
    isPrimary: true, detectedAt: new Date(TIME), sourceFrameId: null, boundingBox: null, alert: { status: "PENDING" } }, media: new Map() };
  transactions = 0; locks = 0; options = null; lockTail = Promise.resolve(); mediaFailure = null; attachFailure = null;
});
const create = (body = payload()) => createRobotDetectionSnapshot(ROBOT, DETECTION, body);
const read = (mediaId) => getRobotAlertSnapshot(ROBOT, ALERT, { mediaId });

test("real PNG and JPEG decode, attach atomically and return metadata without private bytes or storage key", async () => {
  for (const [bytes, mimeType] of [[image, "image/png"], [jpeg, "image/jpeg"]]) {
    state.detection.sourceFrameId = null; state.detection.boundingBox = null; state.media.clear();
    const result = await create(payload(bytes, mimeType));
    assert.equal(result.wasCreated, true); assert.equal(result.detectionId, DETECTION);
    assert.equal(result.media.widthPx, 64); assert.equal(result.media.heightPx, 48);
    assert.equal(result.media.byteSize, bytes.length); assert.equal(result.media.mimeType, mimeType);
    assert.equal(result.media.previewAvailable, true); assert.deepEqual(result.boundingBox, box);
    assert.equal(result.media.contentBytes, undefined); assert.equal(result.media.storageKey, undefined);
    assert.equal(state.media.size, 1); assert.equal(state.detection.sourceFrameId, result.media.id);
    assert.deepEqual(state.detection.boundingBox, box); assert.deepEqual(options, { isolationLevel: "ReadCommitted" });
    assert.equal([...state.media.values()][0].storageKey, `db/detection/${DETECTION}`);
    assert.equal((await read(result.media.id)).bytes.equals(bytes), true);
  }
});

test("exact retries preserve identity after review starts; changed bytes, metadata or box conflict", async () => {
  const first = await create();
  state.detection.alert.status = "VERIFIED";
  const same = await create({ ...payload(), capturedAt: "2026-09-10T13:00:00+03:00" });
  assert.equal(same.wasCreated, false); assert.equal(same.media.id, first.media.id);
  for (const change of [{ dataBase64: (await sharp(image).png({ compressionLevel: 0 }).toBuffer()).toString("base64") },
    { capturedAt: "2026-09-10T09:59:59Z" }, { boundingBox: null },
    { boundingBox: { ...box, x: 0.2 } }]) {
    await assert.rejects(create({ ...payload(), ...change }), { status: 409 });
  }
  await assert.rejects(create(payload(jpeg, "image/jpeg")), { status: 409 });
  assert.equal(state.media.size, 1);
});

test("concurrent identical and conflicting uploads serialize through parent alert then detection", async () => {
  const repeated = await Promise.all([create(), create()]);
  assert.deepEqual(repeated.map((value) => value.wasCreated).sort(), [false, true]);
  assert.equal(repeated[0].media.id, repeated[1].media.id); assert.equal(state.media.size, 1);
  const conflict = await Promise.allSettled([create(), create({ ...payload(), boundingBox: null })]);
  assert.equal(conflict[0].status, "fulfilled"); assert.equal(conflict[1].reason.status, 409);
  assert.equal(state.media.size, 1); assert.equal(locks, 4);
});

test("absent bounding boxes use database NULL; reviewed alerts and legacy attachments reject new evidence", async () => {
  for (const status of ["UNDER_REVIEW", "VERIFIED", "FALSE_POSITIVE"]) {
    state.detection.alert.status = status;
    await assert.rejects(create(), { status: 409 }); assert.equal(state.media.size, 0);
  }
  state.detection.alert.status = "PENDING";
  const result = await create({ ...payload(), boundingBox: null });
  assert.equal(result.boundingBox, null); assert.equal(state.detection.boundingBox, null);
  const legacy = state.media.get(result.media.id); legacy.contentBytes = null;
  await assert.rejects(create({ ...payload(), boundingBox: null }), { status: 409 });
  await assert.rejects(read(result.media.id), { status: 404 });
  assert.equal(state.media.size, 1);
});

test("payload fields, canonical base64, bytes limit and normalized boxes reject before database access", async () => {
  const invalid = [null, [], {}, { ...payload(), storageKey: "anything" }, { ...payload(), mimeType: "image/gif" },
    { ...payload(), capturedAt: "2026-09-10T10:00:00" }, { ...payload(), capturedAt: "2026-02-30T10:00:00Z" },
    { ...payload(), capturedAt: new Date(Date.now() + 600000).toISOString() },
    { ...payload(), dataBase64: "" }, { ...payload(), dataBase64: "a" }, { ...payload(), dataBase64: "AB==" },
    { ...payload(), dataBase64: `${payload().dataBase64}\n` }, { ...payload(), dataBase64: "aGVsbG8_" },
    { ...payload(), dataBase64: Buffer.alloc(MAX_SNAPSHOT_BYTES + 1).toString("base64") }];
  for (const boundingBox of [[], {}, { ...box, extra: 1 }, { ...box, width: 0 }, { ...box, x: -0.1 },
    { ...box, x: NaN }, { ...box, x: "0.1" }, { ...box, x: 0.9 }, { ...box, height: 1 },
    { ...box, x: 0.4, width: 0.6000000000000001 }, { ...box, y: 0.4, height: 0.6000000000000001 }]) {
    invalid.push({ ...payload(), boundingBox });
  }
  for (const body of invalid) await assert.rejects(create(body), { status: 400 });
  await assert.rejects(createRobotDetectionSnapshot("bad", DETECTION, payload()), { status: 400 });
  await assert.rejects(createRobotDetectionSnapshot(ROBOT, "bad", payload()), { status: 400 });
  assert.equal(transactions, 0);
});

test("corrupt and truncated files, MIME mismatch, dimensions and EXIF orientation are rejected by actual decoding", async () => {
  const large = await sharp({ create: { width: 4097, height: 1, channels: 3, background: "red" } }).png().toBuffer();
  const oriented = await sharp(image).jpeg().withMetadata({ orientation: 6 }).toBuffer();
  const corrupt = Buffer.from(image); corrupt[Math.floor(image.length / 2)] ^= 1;
  for (const body of [payload(Buffer.from("not an image")), payload(image, "image/jpeg"),
    payload(jpeg, "image/png"), payload(corrupt), payload(image.subarray(0, image.length - 12)),
    payload(jpeg.subarray(0, jpeg.length - 2), "image/jpeg"), payload(image.subarray(0, image.length / 2)),
    payload(jpeg.subarray(0, jpeg.length / 2), "image/jpeg"), payload(Buffer.concat([jpeg, jpeg]), "image/jpeg"),
    payload(large), payload(oriented, "image/jpeg")]) {
    await assert.rejects(create(body), { status: 400 });
  }
  assert.equal(transactions, 0); assert.equal(state.media.size, 0);
});

test("APNG animation chunks cannot masquerade as a single PNG image", async () => {
  // Only the acTL presence matters: reject it before libvips can decode just frame one.
  const animation = Buffer.alloc(20); animation.writeUInt32BE(8); animation.write("acTL", 4);
  const apng = Buffer.concat([image.subarray(0, 33), animation, image.subarray(33)]);
  await assert.rejects(create(payload(apng)), { status: 400 }); assert.equal(transactions, 0);
});

test("scope, primary detection and capture time prevent linking another robot or a later camera frame", async () => {
  await assert.rejects(createRobotDetectionSnapshot(OTHER, DETECTION, payload()), { status: 404 });
  await assert.rejects(createRobotDetectionSnapshot(ROBOT, OTHER, payload()), { status: 404 });
  await assert.rejects(create({ ...payload(), capturedAt: "2026-09-10T10:00:00.001Z" }), { status: 400 });
  state.detection.isPrimary = false;
  await assert.rejects(create(), { status: 404 }); state.detection.isPrimary = true;
  state.detection.alertId = null;
  await assert.rejects(create(), { status: 404 }); assert.equal(state.media.size, 0);
});

test("the shared parent lock serializes a review claim before upload and refuses late attachment", async () => {
  let releaseReview, reviewLocked;
  const locked = new Promise((resolve) => { reviewLocked = resolve; });
  const release = new Promise((resolve) => { releaseReview = resolve; });
  const claiming = db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "alerts" WHERE "id" = ${ALERT}::uuid FOR UPDATE`;
    reviewLocked(); await release;
    await tx.$queryRaw`SELECT "id" FROM "detections" WHERE "id" = ${DETECTION}::uuid FOR UPDATE`;
    // This models the committed parent status change made by the review writer.
    await tx.detection.update({ where: { id: DETECTION }, data: { alert: { status: "UNDER_REVIEW" }, boundingBox: Prisma.DbNull } });
  });
  await locked;
  const uploading = create(); releaseReview(); await claiming;
  await assert.rejects(uploading, { status: 409 });
  assert.equal(state.media.size, 0); assert.equal(state.detection.sourceFrameId, null);
});

test("failed media or linkage writes roll back both records and allow the original upload afterward", async () => {
  mediaFailure = Error("media insert failed");
  await assert.rejects(create(), /media insert failed/);
  assert.equal(state.media.size, 0); assert.equal(state.detection.sourceFrameId, null);
  mediaFailure = null; attachFailure = Error("detection update failed");
  await assert.rejects(create(), /detection update failed/);
  assert.equal(state.media.size, 0); assert.equal(state.detection.sourceFrameId, null);
  attachFailure = null; assert.equal((await create()).wasCreated, true);
});

test("binary reads require exact robot, alert, media and supported consistent metadata", async () => {
  const first = await create();
  await assert.rejects(getRobotAlertSnapshot(OTHER, ALERT, { mediaId: first.media.id }), { status: 404 });
  await assert.rejects(getRobotAlertSnapshot(ROBOT, OTHER, { mediaId: first.media.id }), { status: 404 });
  await assert.rejects(read(OTHER), { status: 404 });
  for (const query of [{}, { mediaId: "bad" }, { mediaId: first.media.id, url: "anything" }, { mediaId: [first.media.id] }]) {
    await assert.rejects(getRobotAlertSnapshot(ROBOT, ALERT, query), { status: 400 });
  }
  const media = state.media.get(first.media.id), original = { ...media };
  for (const change of [{ byteSize: media.byteSize + 1 }, { byteSize: MAX_SNAPSHOT_BYTES + 1 },
    { mimeType: "image/svg+xml" }, { widthPx: 0 }, { widthPx: 4097 }, { cameraId: OTHER },
    { contentBytes: Buffer.alloc(media.byteSize) }]) {
    Object.assign(media, original, change); await assert.rejects(read(first.media.id), { status: 404 });
  }
});

test("controllers return creation/retry status and bounded binary bytes with no-store/nosniff", async () => {
  const response = { status(value) { this.statusCode = value; return this; },
    json(value) { this.body = value; return this; }, set(value) { this.headers = value; return this; },
    send(value) { this.body = value; return this; } };
  const request = { params: { robotId: ROBOT, detectionId: DETECTION, alertId: ALERT }, body: payload() };
  await controller.createRobotDetectionSnapshot(request, response, (error) => { throw error; });
  assert.equal(response.statusCode, 201); const mediaId = response.body.media.id;
  await controller.createRobotDetectionSnapshot(request, response, (error) => { throw error; });
  assert.equal(response.statusCode, 200);
  await controller.getRobotAlertSnapshot({ ...request, query: { mediaId } }, response, (error) => { throw error; });
  assert.equal(response.statusCode, 200); assert.equal(response.body.equals(image), true);
  assert.deepEqual(response.headers, { "Content-Type": "image/png", "Content-Length": String(image.length),
    "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  let forwarded;
  await controller.getRobotAlertSnapshot({ ...request, query: {} }, response, (error) => { forwarded = error; });
  assert.equal(forwarded.status, 400);
});
