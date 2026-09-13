import { isUuid } from "./uuid.js";
import { parseRfc3339Timestamp } from "./timestamp.js";

const SNAPSHOT_VERSION = 1;
const MAX_SNAPSHOT_LENGTH = 1024;
const MAX_TELEMETRY_ID = 2147483647;
const TELEMETRY_RANGES = new Set(["1h", "6h", "24h"]);
const SNAPSHOT_FIELDS = [
  "highWaterId", "range", "robotId", "version", "windowEnd",
];

function invalidSnapshot() {
  const error = new Error("Invalid telemetry snapshot. Refresh the first page.");
  error.status = 400;
  return error;
}

function validateSnapshotState(state) {
  if (
    state === null ||
    typeof state !== "object" ||
    Array.isArray(state) ||
    Object.keys(state).sort().join(",") !== SNAPSHOT_FIELDS.join(",") ||
    state.version !== SNAPSHOT_VERSION ||
    !isUuid(state.robotId) ||
    state.robotId.length !== 36 ||
    !TELEMETRY_RANGES.has(state.range) ||
    !Number.isInteger(state.highWaterId) ||
    state.highWaterId < 0 ||
    state.highWaterId > MAX_TELEMETRY_ID
  ) {
    throw invalidSnapshot();
  }

  let windowEnd;
  try {
    windowEnd = parseRfc3339Timestamp(state.windowEnd, "snapshot.windowEnd");
  } catch {
    throw invalidSnapshot();
  }
  if (windowEnd.toISOString() !== state.windowEnd) {
    throw invalidSnapshot();
  }
  return windowEnd;
}

// A snapshot is bounded query state, not a session or authentication credential.
// The service still applies robot authorization and its own fixed query filters.
export function encodeTelemetrySnapshot({ robotId, range, windowEnd, highWaterId }) {
  if (windowEnd instanceof Date && Number.isNaN(windowEnd.getTime())) {
    throw invalidSnapshot();
  }
  const state = {
    version: SNAPSHOT_VERSION,
    robotId,
    range,
    windowEnd: windowEnd instanceof Date ? windowEnd.toISOString() : windowEnd,
    highWaterId,
  };
  validateSnapshotState(state);
  return Buffer.from(JSON.stringify(state), "utf8").toString("base64url");
}

export function decodeTelemetrySnapshot(
  token,
  { robotId, range, nowMs = Date.now() },
) {
  if (
    typeof token !== "string" ||
    token.length === 0 ||
    token.length > MAX_SNAPSHOT_LENGTH ||
    !/^[A-Za-z0-9_-]+$/.test(token) ||
    !isUuid(robotId) ||
    robotId.length !== 36 ||
    !TELEMETRY_RANGES.has(range) ||
    !Number.isFinite(nowMs)
  ) {
    throw invalidSnapshot();
  }

  let state;
  try {
    const decoded = Buffer.from(token, "base64url");
    if (decoded.toString("base64url") !== token) {
      throw invalidSnapshot();
    }
    state = JSON.parse(decoded.toString("utf8"));
  } catch {
    throw invalidSnapshot();
  }

  const windowEnd = validateSnapshotState(state);
  if (
    state.robotId.toLowerCase() !== robotId.toLowerCase() ||
    state.range !== range ||
    windowEnd.getTime() > nowMs
  ) {
    throw invalidSnapshot();
  }

  return { windowEnd, highWaterId: state.highWaterId };
}
