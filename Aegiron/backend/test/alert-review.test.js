import assert from "node:assert/strict";
import { test, beforeEach, mock } from "node:test";
import { randomUUID } from "node:crypto";

const ROBOT = "00000000-0000-4000-8000-000000000001";
const ALERT = "00000000-0000-4000-8000-000000000002";
const OWNER = "00000000-0000-4000-8000-000000000003";
const OTHER = "00000000-0000-4000-8000-000000000004";
let state, transactions, locks, updates, createFailure, alertFailure, options, lockTail;
let reviewers, lockOrder, userLockHook;

const db = {
  $transaction: async (callback, transactionOptions) => {
    transactions++; options = transactionOptions;
    let working, release;
    const current = () => working ?? state;
    const tx = {
      $queryRaw: async (strings, alertId) => {
        if (strings.join("?").includes('"public"."users"')) {
          lockOrder.push("user");
          assert.ok(strings.join("?").includes("FOR UPDATE"));
          await userLockHook?.();
          return [{ id: alertId }];
        }
        lockOrder.push("alert");
        assert.ok(strings.join("?").includes('SELECT "id" FROM "alerts"'));
        assert.ok(strings.join("?").includes("FOR UPDATE"));
        assert.equal(alertId, ALERT); locks++;
        const previous = lockTail;
        lockTail = new Promise((resolve) => { release = resolve; });
        await previous;
        working = structuredClone(state);
        return [{ id: alertId }];
      },
      user: { async findUnique({ where }) {
        const row = reviewers.get(where.id);
        return row ? { ...row } : null;
      } },
      alert: {
        findFirst: async ({ where }) => {
          const row = current().alert;
          return where.id === row.id && where.detections.some.isPrimary
            && where.detections.some.camera.robotId === row.robotId ? { ...row } : null;
        },
        update: async ({ where, data }) => {
          assert.equal(where.id, ALERT); assert.ok(working, "writes must follow the alert lock");
          updates++;
          if (alertFailure) throw alertFailure;
          Object.assign(working.alert, data);
          return { ...working.alert };
        },
      },
      review: {
        findFirst: async ({ where }) => [...current().reviews.values()].find((row) =>
          row.alertId === where.alertId && (where.id === undefined || row.id === where.id)
          && (where.completedAt === undefined || row.completedAt === where.completedAt)) ?? null,
        create: async ({ data }) => {
          assert.ok(working, "writes must follow the alert lock");
          const row = { id: randomUUID(), ...data, notes: null, decision: null,
            startedAt: new Date(), completedAt: null, reviewer: { displayName: "Fixture admin" } };
          working.reviews.set(row.id, row);
          if (createFailure) throw createFailure;
          return { ...row };
        },
        update: async ({ where, data }) => {
          assert.ok(working, "writes must follow the alert lock"); updates++;
          const row = working.reviews.get(where.id);
          Object.assign(row, data); return { ...row };
        },
      },
    };
    try {
      const result = await callback(tx);
      if (working) state = working;
      return result;
    } finally { release?.(); }
  },
};
mock.module(new URL("../src/config/database.js", import.meta.url), { namedExports: { prisma: db } });
const { startRobotAlertReview, updateRobotAlertReview } = await import("../src/services/alert-review.service.js");
const controller = await import("../src/controllers/alert-review.controller.js");
beforeEach(() => {
  state = { alert: { id: ALERT, robotId: ROBOT, status: "PENDING" }, reviews: new Map() };
  transactions = 0; locks = 0; updates = 0; createFailure = null; alertFailure = null;
  options = null; lockTail = Promise.resolve();
  reviewers = new Map([OWNER, OTHER].map((id) => [id, { id, isActive: true, deletedAt: null }]));
  lockOrder = []; userLockHook = null;
});
const start = (owner = OWNER, payload = {}) => startRobotAlertReview(ROBOT, ALERT, owner, payload);
const save = (reviewId, body, owner = OWNER) => updateRobotAlertReview(ROBOT, ALERT, reviewId, owner, body);

test("review start atomically claims a pending alert and same-owner retry keeps identity and time", async () => {
  const first = await start();
  assert.equal(first.wasCreated, true); assert.equal(first.alert.status, "under-review");
  assert.equal(first.review.reviewerId, OWNER); assert.equal(first.review.alertId, ALERT);
  assert.equal(first.review.notes, null); assert.equal(first.review.decision, null);
  assert.equal(first.review.completedAt, null);
  const retry = await start();
  assert.equal(retry.wasCreated, false); assert.deepEqual(retry.review, first.review);
  assert.equal(state.reviews.size, 1); assert.equal(locks, 2); assert.equal(updates, 1);
  assert.deepEqual(options, { isolationLevel: "ReadCommitted" });
});

test("competing starts serialize through the alert lock with one winner and no second owner", async () => {
  const competing = await Promise.allSettled([start(), start(OTHER)]);
  assert.equal(competing[0].status, "fulfilled");
  assert.equal(competing[1].status, "rejected"); assert.equal(competing[1].reason.status, 409);
  assert.equal(state.reviews.size, 1); assert.equal([...state.reviews.values()][0].reviewerId, OWNER);
  assert.equal(locks, 2); assert.equal(updates, 1);
  const retries = await Promise.all([start(), start()]);
  assert.equal(retries[0].review.id, competing[0].value.review.id);
  assert.equal(retries[1].review.id, competing[0].value.review.id);
  assert.equal(state.reviews.size, 1);
});

test("notes save remains open, accepts multiline and empty, and never changes the owner", async () => {
  const first = await start();
  const notes = "First line\nSecond line\ttext";
  const saved = await save(first.review.id, { notes });
  assert.equal(saved.review.notes, notes); assert.equal(saved.review.decision, null);
  assert.equal(saved.review.completedAt, null); assert.equal(saved.alert.status, "under-review");
  assert.equal((await save(first.review.id, { notes: "" })).review.notes, null);
  assert.equal((await save(first.review.id, { notes: "x".repeat(500) })).review.notes.length, 500);
  const before = structuredClone(state);
  await assert.rejects(save(first.review.id, { notes: "another owner" }, OTHER), { status: 409 });
  assert.deepEqual(state, before);
});

test("final decisions commit review and alert together; exact retry preserves the original completion time", async () => {
  for (const decision of ["verified", "false-positive"]) {
    state = { alert: { id: ALERT, robotId: ROBOT, status: "PENDING" }, reviews: new Map() };
    const first = await start();
    const body = { notes: "Decision evidence", decision };
    const completed = await save(first.review.id, body);
    assert.equal(completed.review.decision, decision); assert.equal(completed.alert.status, decision);
    assert.ok(Number.isFinite(Date.parse(completed.review.completedAt)));
    const updateCount = updates;
    assert.deepEqual(await save(first.review.id, body), completed);
    assert.equal(updates, updateCount, "exact final retry must not rewrite completion time");
    for (const change of [{ notes: "changed", decision }, { notes: body.notes },
      { notes: body.notes, decision: decision === "verified" ? "false-positive" : "verified" }]) {
      await assert.rejects(save(first.review.id, change), { status: 409 });
    }
    await assert.rejects(save(first.review.id, body, OTHER), { status: 409 });
    await assert.rejects(start(), { status: 409 });
    assert.equal(state.reviews.size, 1);
  }
});

test("invalid IDs, payload fields, notes and decisions fail before touching the database", async () => {
  for (const payload of [null, [], { reviewerId: OTHER }, { notes: "not a start field" }]) {
    await assert.rejects(start(OWNER, payload), { status: 400 });
  }
  await assert.rejects(startRobotAlertReview("bad", ALERT, OWNER, {}), { status: 400 });
  await assert.rejects(startRobotAlertReview(ROBOT, "bad", OWNER, {}), { status: 400 });
  await assert.rejects(start("bad"), { status: 400 });
  for (const body of [null, [], {}, { notes: null }, { notes: 2 }, { notes: "x".repeat(501) },
    { notes: "bad\u0000text" }, { notes: "", decision: null }, { notes: "", decision: "pending" },
    { notes: "", decision: "__proto__" }, { notes: "", reviewerId: OTHER }]) {
    await assert.rejects(save(OTHER, body), { status: 400 });
  }
  await assert.rejects(save("bad", { notes: "" }), { status: 400 });
  await assert.rejects(updateRobotAlertReview("bad", ALERT, OTHER, OWNER, { notes: "" }), { status: 400 });
  await assert.rejects(updateRobotAlertReview(ROBOT, "bad", OTHER, OWNER, { notes: "" }), { status: 400 });
  await assert.rejects(save(OTHER, { notes: "" }, "bad"), { status: 400 });
  assert.equal(transactions, 0); assert.equal(locks, 0);
});

test("foreign and missing alerts or reviews return 404 and cannot mutate another robot", async () => {
  await assert.rejects(startRobotAlertReview(OTHER, ALERT, OWNER, {}), { status: 404 });
  await assert.rejects(startRobotAlertReview(ROBOT, OTHER, OWNER, {}), { status: 404 });
  const first = await start();
  await assert.rejects(save(OTHER, { notes: "" }), { status: 404 });
  await assert.rejects(updateRobotAlertReview(OTHER, ALERT, first.review.id, OWNER, { notes: "" }), { status: 404 });
  assert.equal(state.reviews.size, 1); assert.equal(state.alert.status, "UNDER_REVIEW");
});

test("inconsistent alert and review states fail without reopening or silently taking ownership", async () => {
  state.alert.status = "UNDER_REVIEW";
  await assert.rejects(start(), { status: 409 });
  state.alert.status = "PENDING";
  const first = await start();
  state.alert.status = "VERIFIED";
  await assert.rejects(start(), { status: 409 });
  await assert.rejects(save(first.review.id, { notes: "", decision: "verified" }), { status: 409 });
  state.alert.status = "UNDER_REVIEW";
  const final = await save(first.review.id, { notes: "", decision: "verified" });
  state.reviews.set(OTHER, { ...state.reviews.get(first.review.id), id: OTHER, decision: null, completedAt: null });
  await assert.rejects(save(first.review.id, { notes: "", decision: "verified" }), { status: 409 });
  assert.equal(state.reviews.get(first.review.id).completedAt.toISOString(), final.review.completedAt);
});

test("a database failure never leaves a claimed alert or a review completed without its alert", async () => {
  createFailure = Error("review insert failed");
  await assert.rejects(start(), /review insert failed/);
  assert.equal(state.reviews.size, 0); assert.equal(state.alert.status, "PENDING");
  createFailure = null; alertFailure = Error("alert update failed");
  await assert.rejects(start(), /alert update failed/);
  assert.equal(state.reviews.size, 0); assert.equal(state.alert.status, "PENDING");
  alertFailure = null;
  const first = await start();
  alertFailure = Error("final alert update failed");
  await assert.rejects(save(first.review.id, { notes: "new", decision: "verified" }), /final alert update failed/);
  assert.equal(state.alert.status, "UNDER_REVIEW");
  assert.equal(state.reviews.get(first.review.id).completedAt, null);
  assert.equal(state.reviews.get(first.review.id).notes, null);
});

test("controllers use session owner, creation status and forward errors", async () => {
  const response = { status(value) { this.statusCode = value; return this; }, json(value) { this.body = value; return this; } };
  const request = { params: { robotId: ROBOT, alertId: ALERT }, auth: { user: { id: OWNER } }, body: {} };
  await controller.startRobotAlertReview(request, response, (error) => { throw error; });
  assert.equal(response.statusCode, 201); assert.equal(response.body.review.reviewerId, OWNER);
  await controller.startRobotAlertReview(request, response, (error) => { throw error; });
  assert.equal(response.statusCode, 200);
  request.params.reviewId = response.body.review.id; request.body = { notes: "Verified", decision: "verified" };
  await controller.updateRobotAlertReview(request, response, (error) => { throw error; });
  assert.equal(response.statusCode, 200); assert.equal(response.body.alert.status, "verified");
  let forwarded;
  await controller.startRobotAlertReview({ ...request, body: { reviewerId: OTHER } }, response, (error) => { forwarded = error; });
  assert.equal(forwarded.status, 400);
});


test("a new review claim locks and rechecks its user before touching the alert", async () => {
  await start();
  assert.deepEqual(lockOrder, ["user", "alert"]);
});
for (const unavailable of ["disabled", "deleted", "missing"]) {
  test(`a ${unavailable} user cannot claim an alert after waiting for its account lock`, async () => {
    userLockHook = () => {
      if (unavailable === "disabled") reviewers.get(OWNER).isActive = false;
      if (unavailable === "deleted") reviewers.get(OWNER).deletedAt = new Date();
      if (unavailable === "missing") reviewers.delete(OWNER);
    };
    await assert.rejects(start(), { status: 403 });
    assert.deepEqual(lockOrder, ["user"]);
    assert.equal(state.reviews.size, 0); assert.equal(state.alert.status, "PENDING");
    assert.equal(locks, 0); assert.equal(updates, 0);
  });
}
