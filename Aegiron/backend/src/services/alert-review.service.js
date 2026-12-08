import { prisma } from "../config/database.js";
import { isUuid } from "../utils/uuid.js";

const DECISIONS = { verified: "VERIFIED", "false-positive": "FALSE_POSITIVE" };
const reviewSelect = {
  id: true, alertId: true, reviewerId: true, notes: true, decision: true,
  startedAt: true, completedAt: true,
  reviewer: { select: { displayName: true } },
};
function fail(status, message) { throw Object.assign(new Error(message), { status }); }
function uuid(value, name) {
  if (!isUuid(value)) fail(400, `Invalid ${name}.`);
  return value.toLowerCase();
}
function body(value, allowed) {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || Object.keys(value).some((key) => !allowed.includes(key))) {
    fail(400, "Review must contain only supported fields.");
  }
}
function parseUpdate(payload) {
  body(payload, ["notes", "decision"]);
  if (typeof payload.notes !== "string" || payload.notes.length > 500
    || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(payload.notes)) {
    fail(400, "Notes must be a string of at most 500 characters.");
  }
  if (payload.decision !== undefined
    && (typeof payload.decision !== "string" || !Object.hasOwn(DECISIONS, payload.decision))) {
    fail(400, "Invalid review decision.");
  }
  return { notes: payload.notes === "" ? null : payload.notes,
    decision: payload.decision === undefined ? null : DECISIONS[payload.decision] };
}
const statusName = (value) => value.toLowerCase().replaceAll("_", "-");
function result(alert, review) {
  return {
    alert: { id: alert.id, status: statusName(alert.status) },
    review: {
      id: review.id, alertId: review.alertId, reviewerId: review.reviewerId ?? null,
      reviewer: review.reviewer?.displayName ?? "Reviewer unavailable", notes: review.notes,
      decision: review.decision ? statusName(review.decision) : null,
      startedAt: review.startedAt.toISOString(), completedAt: review.completedAt?.toISOString() ?? null,
    },
  };
}
async function lockAlert(tx, robotId, alertId) {
  const where = { id: alertId, detections: { some: { isPrimary: true, camera: { robotId } } } };
  if (!await tx.alert.findFirst({ where, select: { id: true } })) fail(404, "Alert not found for this robot.");
  // All review writers lock the same alert, so a second request reads the committed
  // state after the first request finishes instead of creating another open review.
  await tx.$queryRaw`SELECT "id" FROM "alerts" WHERE "id" = ${alertId}::uuid FOR UPDATE`;
  const alert = await tx.alert.findFirst({ where, select: { id: true, status: true } });
  if (!alert) fail(404, "Alert not found for this robot.");
  return alert;
}

export async function startRobotAlertReview(robotId, alertId, reviewerId, payload) {
  robotId = uuid(robotId, "robot ID"); alertId = uuid(alertId, "alert ID");
  reviewerId = uuid(reviewerId, "reviewer ID");
  body(payload, []);
  return prisma.$transaction(async (tx) => {
    // Serialize account deletion and review creation without discarding history.
    // Keep user → alert as the lock order for every new claim.
    await tx.$queryRaw`SELECT "id" FROM "public"."users"
      WHERE "id" = ${reviewerId}::uuid FOR UPDATE`;
    const reviewer = await tx.user.findUnique({
      where: { id: reviewerId }, select: { id: true, isActive: true, deletedAt: true },
    });
    if (!reviewer?.isActive || reviewer.deletedAt) fail(403, "Reviewing user is no longer active.");
    const alert = await lockAlert(tx, robotId, alertId);
    const open = await tx.review.findFirst({ where: { alertId, completedAt: null }, select: reviewSelect });
    if (alert.status === "UNDER_REVIEW" && open && open.decision === null) {
      if (open.reviewerId !== reviewerId) fail(409, "This alert is already being reviewed by another user.");
      return { wasCreated: false, ...result(alert, open) };
    }
    if (alert.status !== "PENDING" || open) fail(409, "This alert cannot be opened for review.");
    const review = await tx.review.create({ data: { alertId, reviewerId }, select: reviewSelect });
    const updated = await tx.alert.update({ where: { id: alertId }, data: { status: "UNDER_REVIEW" }, select: { id: true, status: true } });
    return { wasCreated: true, ...result(updated, review) };
  }, { isolationLevel: "ReadCommitted" });
}

export async function updateRobotAlertReview(robotId, alertId, reviewId, reviewerId, payload) {
  robotId = uuid(robotId, "robot ID"); alertId = uuid(alertId, "alert ID");
  reviewId = uuid(reviewId, "review ID"); reviewerId = uuid(reviewerId, "reviewer ID");
  const value = parseUpdate(payload);
  return prisma.$transaction(async (tx) => {
    const alert = await lockAlert(tx, robotId, alertId);
    const review = await tx.review.findFirst({ where: { id: reviewId, alertId }, select: reviewSelect });
    if (!review) fail(404, "Review not found for this alert.");
    if (review.reviewerId !== reviewerId) fail(409, "Only the user who started this review may update it.");
    const open = await tx.review.findFirst({ where: { alertId, completedAt: null }, select: reviewSelect });
    if (review.completedAt !== null) {
      if (open) fail(409, "The alert review state is inconsistent.");
      if (value.decision !== null && review.decision === value.decision
        && alert.status === value.decision && review.notes === value.notes) return result(alert, review);
      fail(409, "This review has already been completed.");
    }
    if (alert.status !== "UNDER_REVIEW" || review.decision !== null || open?.id !== review.id) {
      fail(409, "This alert does not have an open review.");
    }
    const updatedReview = await tx.review.update({ where: { id: reviewId }, data: {
      notes: value.notes,
      ...(value.decision === null ? {} : { decision: value.decision, completedAt: new Date() }),
    }, select: reviewSelect });
    const updatedAlert = value.decision === null ? alert : await tx.alert.update({
      where: { id: alertId }, data: { status: value.decision }, select: { id: true, status: true },
    });
    return result(updatedAlert, updatedReview);
  }, { isolationLevel: "ReadCommitted" });
}
