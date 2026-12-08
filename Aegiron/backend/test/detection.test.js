import assert from "node:assert/strict";
import { test, beforeEach, mock } from "node:test";
import { randomUUID } from "node:crypto";
import { Prisma } from "../generated/prisma/client.ts";

const ROBOT = "00000000-0000-4000-8000-000000000001";
const CAMERA = "00000000-0000-4000-8000-000000000002";
const OTHER = "00000000-0000-4000-8000-000000000003";
const EVENT = "00000000-0000-4000-8000-000000000004";
const camera = { id: CAMERA, robotId: ROBOT, code: "CAM-1", name: "Camera one" };
const payload = () => ({ detectionId: EVENT, cameraId: CAMERA,
  model: { name: "detector", version: "1.0" }, objectType: "person",
  confidence: 0.89, severity: "warning", detectedAt: "2026-09-10T10:00:00.000Z" });
let rows, models, transactions, creates, createFailure, modelRaces, lastListQuery, lastOptions, committedWinner;
const db = {
  $queryRaw: async (strings, mediaId) => {
    assert.ok(strings.join("?").includes('octet_length("content_bytes")'));
    const media = [...rows.values()].find((row) => row.sourceFrame?.id === mediaId)?.sourceFrame;
    return media ? [{ byteLength: media.contentBytes?.length ?? null }] : [];
  },
  camera: { findFirst: async ({ where }) => where.id === CAMERA && where.robotId === ROBOT ? camera : null },
  robot: { findUnique: async ({ where }) => where.id === ROBOT ? { id: ROBOT } : null },
  aiModelVersion: { upsert: async ({ create }) => {
    if (modelRaces > 0) { modelRaces--; throw Object.assign(Error("unique race"), { code: "P2002" }); }
    const key = `${create.modelName}:${create.version}`;
    if (!models.has(key)) models.set(key, { id: randomUUID(), ...create });
    return models.get(key);
  } },
  detection: {
    findUnique: async ({ where }) => rows.get(where.publicId) ?? null,
    create: async ({ data }) => {
      creates++;
      const model = [...models.values()].find((item) => item.id === data.aiModelVersion.connect.id);
      assert.equal(data.camera.connect.id, CAMERA);
      const row = { ...data, id: randomUUID(), cameraId: CAMERA, camera,
        aiModelVersion: model, receivedAt: new Date(),
        alert: { id: randomUUID(), ...data.alert.create, createdAt: new Date(), readAt: null },
      };
      rows.set(row.publicId, row);
      if (createFailure) throw createFailure;
      return row;
    },
  },
  alert: {
    findFirst: async (query) => {
      lastListQuery = query;
      const row = list(query.where).find((item) => item.alert.id === query.where.id);
      return row ? { ...row.alert, detections: [{ ...row, sourceFrame: row.sourceFrame ?? null }],
        reviews: row.reviews ?? [], tagLinks: row.tagLinks ?? [] } : null;
    },
    groupBy: async ({ where }) => {
      const counts = new Map();
      for (const row of list(where)) counts.set(row.alert.status, (counts.get(row.alert.status) ?? 0) + 1);
      return [...counts].map(([status, count]) => ({ status, _count: { _all: count } }));
    },
    count: async ({ where }) => list(where).length,
    findMany: async (query) => {
      lastListQuery = query;
      return list(query.where).slice(query.skip, query.skip + query.take).map((row) => ({ ...row.alert, detections: [row] }));
    },
  },
  $transaction: async (fn, options) => {
    transactions++; lastOptions = options;
    const originalRows = new Map(rows), originalModels = new Map(models);
    try { return await fn(db); }
    catch (error) {
      rows = originalRows; models = originalModels;
      if (committedWinner) { rows.set(committedWinner.publicId, committedWinner); committedWinner = null; }
      throw error;
    }
  },
};
function list(where) {
  const robotId = where.detections.some.camera.robotId;
  return [...rows.values()].filter((row) => row.camera.robotId === robotId && row.isPrimary
    && (!where.status || row.alert.status === where.status));
}
mock.module(new URL("../src/config/database.js", import.meta.url), { namedExports: { prisma: db } });
const { createRobotDetection, getRobotAlerts, getRobotAlert } = await import("../src/services/detection.service.js");
const controller = await import("../src/controllers/detection.controller.js");
beforeEach(() => {
  rows = new Map(); models = new Map(); transactions = 0; creates = 0;
  createFailure = null; modelRaces = 0; lastListQuery = null; lastOptions = null;
  committedWinner = null;
});

test("AI result creates a pending alert and returns numeric confidence with original observation time", async () => {
  const result = await createRobotDetection(ROBOT, payload());
  assert.equal(result.wasCreated, true);
  assert.equal(result.detection.confidence, 0.89);
  assert.equal(result.detection.detectedAt, payload().detectedAt);
  assert.equal(result.detection.alert.status, "pending");
  assert.equal(result.detection.alert.severity, "warning");
  assert.equal(result.detection.gps, null);
  assert.equal(result.detection.publicId, `DET-${EVENT}`);
  assert.equal(models.size, 1); assert.equal(rows.size, 1);
});

test("retries preserve IDs, receipt time and human review state while changed content conflicts", async () => {
  const initial = await createRobotDetection(ROBOT, payload());
  rows.get(`DET-${EVENT}`).alert.status = "VERIFIED";
  const retry = await createRobotDetection(ROBOT, { ...payload(), detectedAt: "2026-09-10T13:00:00+03:00" });
  assert.equal(retry.wasCreated, false); assert.equal(creates, 1);
  assert.equal(retry.detection.id, initial.detection.id);
  assert.equal(retry.detection.receivedAt, initial.detection.receivedAt);
  assert.equal(retry.detection.alert.status, "verified");
  for (const change of [{ confidence: 0.9 }, { severity: "critical" }, { objectType: "other" },
    { model: { name: "detector", version: "2" } }, { detectedAt: "2026-09-10T10:00:01Z" }]) {
    await assert.rejects(createRobotDetection(ROBOT, { ...payload(), ...change }), { status: 409 });
  }
  assert.equal(rows.size, 1);
});

test("numeric boundaries, rounding and paired GPS retain zeros without inventing a location", async () => {
  const body = { ...payload(), confidence: 0.123456,
    gps: { latitude: 0, longitude: 0, altitudeM: 0, observedAt: "2026-09-10T09:59:00Z" } };
  const result = await createRobotDetection(ROBOT, body);
  assert.equal(result.detection.confidence, 0.1235);
  assert.equal(result.detection.gps.latitude, 0); assert.equal(result.detection.gps.altitudeM, 0);
  assert.equal((await createRobotDetection(ROBOT, { ...body, confidence: 0.1235 })).wasCreated, false);
  for (const confidence of [0, 1]) {
    const accepted = await createRobotDetection(ROBOT, { ...payload(), detectionId: randomUUID(), confidence });
    assert.equal(accepted.detection.confidence, confidence);
  }
});

test("invalid messages fail before database access", async () => {
  const invalid = [null, [], {}, { ...payload(), status: "verified" }, { ...payload(), severity: "__proto__" },
    { ...payload(), detectionId: "bad" }, { ...payload(), cameraId: "bad" },
    { ...payload(), objectType: " " }, { ...payload(), model: { name: "detector" } },
    { ...payload(), confidence: "0.89" }, { ...payload(), confidence: 89 },
    { ...payload(), confidence: -0.1 }, { ...payload(), confidence: NaN },
    { ...payload(), detectedAt: "2026-02-30T12:00:00Z" },
    { ...payload(), detectedAt: "2026-09-10T12:00:00" },
    { ...payload(), detectedAt: new Date(Date.now() + 600000).toISOString() },
    { ...payload(), gps: { latitude: 31 } },
    { ...payload(), gps: { latitude: 0, longitude: 181, observedAt: payload().detectedAt } },
    { ...payload(), gps: { latitude: 0, longitude: 0 } },
    { ...payload(), model: { ...payload().model, surprise: 1 } }];
  for (const body of invalid) await assert.rejects(createRobotDetection(ROBOT, body), { status: 400 });
  await assert.rejects(createRobotDetection("invalid", payload()), { status: 400 });
  assert.equal(transactions, 0);
});

test("a camera belonging to another robot cannot be used for ingestion", async () => {
  await assert.rejects(createRobotDetection(OTHER, payload()), { status: 404 });
  await assert.rejects(createRobotDetection(ROBOT, { ...payload(), cameraId: OTHER }), { status: 404 });
  assert.equal(creates, 0); assert.equal(models.size, 0);
});

test("failed writes roll back the model and detection; unique races retry in fresh transactions", async () => {
  createFailure = Error("database disconnected");
  await assert.rejects(createRobotDetection(ROBOT, payload()), /database disconnected/);
  assert.equal(rows.size, 0); assert.equal(models.size, 0);
  createFailure = null; modelRaces = 1;
  const result = await createRobotDetection(ROBOT, payload());
  assert.equal(result.wasCreated, true); assert.equal(transactions, 3);
  assert.equal(rows.size, 1);
});

test("persistent unique conflicts are bounded and return 409 without partial writes", async () => {
  createFailure = Object.assign(Error("unique conflict"), { code: "P2002" });
  await assert.rejects(createRobotDetection(ROBOT, payload()), { status: 409 });
  assert.equal(transactions, 3); assert.equal(rows.size, 0); assert.equal(models.size, 0);
});

test("a concurrent winner is compared after the failed insert, returning the existing result or 409", async () => {
  const first = await createRobotDetection(ROBOT, payload());
  const winner = rows.get(`DET-${EVENT}`);
  rows.clear(); committedWinner = winner;
  createFailure = Object.assign(Error("another worker committed first"), { code: "P2002" });
  const retry = await createRobotDetection(ROBOT, payload());
  assert.equal(retry.wasCreated, false); assert.equal(retry.detection.id, first.detection.id);
  rows.clear(); committedWinner = winner;
  await assert.rejects(createRobotDetection(ROBOT, { ...payload(), confidence: 0.1 }), { status: 409 });
  assert.equal(rows.size, 1); assert.equal(rows.get(`DET-${EVENT}`).confidence.toNumber(), 0.89);
});

test("alert list filters by robot and status, bounds pagination, and reads count and rows consistently", async () => {
  for (let i = 0; i < 3; i++) await createRobotDetection(ROBOT, { ...payload(), detectionId: randomUUID() });
  [...rows.values()][0].alert.status = "VERIFIED";
  const foreign = { ...[...rows.values()][0], publicId: "foreign", camera: { ...camera, robotId: OTHER } };
  rows.set("foreign", foreign);
  const result = await getRobotAlerts(ROBOT, { page: "2", pageSize: "1", status: "pending" });
  assert.equal(result.totalCount, 2); assert.equal(result.totalPages, 2); assert.equal(result.alerts.length, 1);
  assert.equal(result.alerts[0].status, "pending");
  assert.deepEqual(result.summary, { total: 3, pending: 2, "under-review": 0, verified: 1, "false-positive": 0 });
  assert.equal(result.alerts[0].detection.alert, undefined);
  assert.deepEqual(lastOptions, { isolationLevel: "RepeatableRead" });
  assert.deepEqual(lastListQuery.orderBy, [{ createdAt: "desc" }, { id: "desc" }]);
  assert.equal(lastListQuery.include.detections.where.camera.robotId, ROBOT);
  assert.equal((await getRobotAlerts(ROBOT, { page: "4", pageSize: "1" })).alerts.length, 0);
  for (const query of [{ page: "0" }, { page: "1.5" }, { pageSize: "101" }, { status: "bogus" },
    { status: ["pending"] }, { search: [] }, { confidence: "invalid" }, { range: "1y" }]) {
    await assert.rejects(getRobotAlerts(ROBOT, query), { status: 400 });
  }
  await assert.rejects(getRobotAlerts(OTHER), { status: 404 });
});

test("empty alert lists return zero totals, not a claim that AI is online", async () => {
  const result = await getRobotAlerts(ROBOT);
  const { robotId, summary, evaluatedAt, ...page } = result;
  assert.equal(robotId, ROBOT); assert.ok(Number.isFinite(Date.parse(evaluatedAt)));
  assert.equal(summary.total, 0);
  assert.deepEqual(page, { page: 1, pageSize: 20, totalCount: 0, totalPages: 0, alerts: [] });
});

test("controller returns 201 for creation, 200 for retry and forwards validation errors", async () => {
  const res = { status(value) { this.statusCode = value; return this; }, json(value) { this.body = value; return this; } };
  const request = { params: { robotId: ROBOT }, body: payload() };
  await controller.createRobotDetection(request, res, (error) => { throw error; });
  assert.equal(res.statusCode, 201); assert.equal(res.body.wasCreated, true);
  await controller.createRobotDetection(request, res, (error) => { throw error; });
  assert.equal(res.statusCode, 200); assert.equal(res.body.wasCreated, false);
  let forwarded;
  await controller.createRobotDetection({ ...request, body: {} }, res, (error) => { forwarded = error; });
  assert.equal(forwarded.status, 400);
});

test("single alert returns its primary detection and explicit absent media, review and GPS", async () => {
  const first = await createRobotDetection(ROBOT, payload());
  const result = await getRobotAlert(ROBOT, first.detection.alert.id);
  assert.equal(result.robot.id, ROBOT);
  assert.equal(result.alert.detection.publicId, `DET-${EVENT}`);
  assert.equal(result.alert.detection.alert, undefined);
  assert.equal(result.alert.status, "pending");
  assert.equal(result.alert.media, null); assert.equal(result.alert.latestReview, null);
  assert.equal(result.alert.detection.gps, null); assert.deepEqual(result.alert.tags, []);
  assert.equal(result.alert.detection.boundingBox, null);
  assert.equal(lastListQuery.where.detections.some.camera.robotId, ROBOT);
  assert.equal(lastListQuery.select.detections.where.isPrimary, true);
  assert.equal(lastListQuery.select.detections.include.sourceFrame.select.storageKey, undefined);
  assert.deepEqual(lastOptions, { isolationLevel: "RepeatableRead" });
});

test("detail reads recorded review and media metadata without exposing a storage key", async () => {
  const first = await createRobotDetection(ROBOT, payload());
  const row = rows.get(`DET-${EVENT}`);
  row.alert.status = "VERIFIED";
  row.sourceFrame = { id: randomUUID(), mimeType: "image/jpeg", byteSize: 500, widthPx: 640, heightPx: 480, capturedAt: new Date(payload().detectedAt) };
  row.reviews = [{ id: randomUUID(), reviewerId: randomUUID(), decision: "VERIFIED", notes: "<script>text</script>", startedAt: new Date(), completedAt: new Date(), reviewer: { displayName: "Reviewer" } }];
  row.tagLinks = [{ tag: { key: "test", name: "Test" } }];
  const detail = await getRobotAlert(ROBOT, first.detection.alert.id);
  assert.equal(detail.alert.latestReview.decision, "verified");
  assert.equal(detail.alert.latestReview.id, row.reviews[0].id);
  assert.equal(detail.alert.latestReview.reviewerId, row.reviews[0].reviewerId);
  assert.equal(detail.alert.latestReview.notes, row.reviews[0].notes);
  assert.equal(detail.alert.media.capturedAt, payload().detectedAt);
  assert.equal(detail.alert.media.previewAvailable, false);
  row.sourceFrame.contentBytes = Buffer.alloc(500);
  row.sourceFrame.cameraId = CAMERA;
  row.sourceFrame.storageKey = "private-do-not-expose";
  row.boundingBox = { x: 0.1, y: 0.2, width: 0.3, height: 0.4 };
  const withImage = await getRobotAlert(ROBOT, first.detection.alert.id);
  assert.equal(withImage.alert.media.previewAvailable, true);
  assert.equal(withImage.alert.media.contentBytes, undefined);
  assert.equal(withImage.alert.media.storageKey, undefined);
  assert.deepEqual(withImage.alert.detection.boundingBox, row.boundingBox);
  assert.equal(detail.alert.tags[0].key, "test");
  assert.equal(detail.alert.status, "verified");
  row.latitude = new Prisma.Decimal(0); row.longitude = new Prisma.Decimal(0); row.gpsObservedAt = null;
  assert.equal((await getRobotAlert(ROBOT, first.detection.alert.id)).alert.detection.gps, null);
});

test("detail rejects invalid IDs and missing or foreign alerts and controller forwards errors", async () => {
  const first = await createRobotDetection(ROBOT, payload());
  await assert.rejects(getRobotAlert("bad", first.detection.alert.id), { status: 400 });
  await assert.rejects(getRobotAlert(ROBOT, "bad"), { status: 400 });
  await assert.rejects(getRobotAlert(ROBOT, randomUUID()), { status: 404 });
  rows.get(`DET-${EVENT}`).camera = { ...camera, robotId: OTHER };
  await assert.rejects(getRobotAlert(ROBOT, first.detection.alert.id), { status: 404 });
  await assert.rejects(getRobotAlert(OTHER, first.detection.alert.id), { status: 404 });
  const res = { status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
  let error;
  await controller.getRobotAlert({ params: { robotId: ROBOT, alertId: "bad" } }, res, (value) => { error = value; });
  assert.equal(error.status, 400);
  rows.get(`DET-${EVENT}`).camera = camera;
  await controller.getRobotAlert({ params: { robotId: ROBOT, alertId: first.detection.alert.id } }, res, (value) => { throw value; });
  assert.equal(res.code, 200); assert.equal(res.body.alert.id, first.detection.alert.id);
});


test("historical alert review remains readable after its reviewer relation becomes null", async () => {
  const first = await createRobotDetection(ROBOT, payload());
  const row = rows.get(`DET-${EVENT}`);
  row.reviews = [{ id: randomUUID(), reviewerId: null, reviewer: null,
    decision: "VERIFIED", notes: "Retained history", startedAt: new Date(), completedAt: new Date() }];
  const detail = await getRobotAlert(ROBOT, first.detection.alert.id);
  assert.equal(detail.alert.latestReview.reviewerId, null);
  assert.equal(detail.alert.latestReview.reviewer, "Reviewer unavailable");
  assert.equal(detail.alert.latestReview.notes, "Retained history");
});
