import { SUBSYSTEM_STATUS_MAX_AGE_MS } from "../config/system-status.js";

export const HEALTH_STATUS_MAP = {
  ONLINE: "online",
  DEGRADED: "degraded",
  OFFLINE: "offline",
  NO_DATA: "no-data",
};

export function evaluateSubsystemHealth(
  sample,
  nowMs,
  maxAgeMs = SUBSYSTEM_STATUS_MAX_AGE_MS,
) {
  if (!sample) {
    return { status: "no-data", reportedStatus: null, isStale: false };
  }

  const reportedStatus = HEALTH_STATUS_MAP[sample.state] ?? "no-data";
  const checkedAtMs = sample.checkedAt?.getTime();
  let isStale =
    !Number.isFinite(checkedAtMs) || nowMs - checkedAtMs >= maxAgeMs;

  // Device clocks may be ahead. The original server receipt bounds current
  // freshness too, so neither clock skew nor a retry extends a sample's life.
  const receivedAt = sample.monitorRun?.completedAt ?? sample.monitorRun?.startedAt;
  if (receivedAt != null) {
    const receivedAtMs = receivedAt.getTime();
    isStale ||= !Number.isFinite(receivedAtMs) || nowMs - receivedAtMs >= maxAgeMs;
  }

  // A recent assessment may explicitly confirm OFFLINE despite an old heartbeat.
  // A live state with a supplied heartbeat needs both timestamps to be fresh.
  if (
    (reportedStatus === "online" || reportedStatus === "degraded") &&
    sample.lastHeartbeatAt != null
  ) {
    const heartbeatMs = sample.lastHeartbeatAt.getTime();
    isStale ||= !Number.isFinite(heartbeatMs) || nowMs - heartbeatMs >= maxAgeMs;
  }

  return {
    status: isStale ? "no-data" : reportedStatus,
    reportedStatus,
    isStale,
  };
}
