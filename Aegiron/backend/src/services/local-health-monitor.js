import { createDatabaseHealthProbe, createHttpHealthProbe } from "./local-health-probes.js";

export const MANAGED_LOCAL_SUBSYSTEM_CODES = Object.freeze(["backend-server", "database"]);
const SAFE_FAILURE_REASONS = new Set([
  "timeout", "http-error", "http-response", "database-error", "database-response", "invalid-response", "probe-error",
]);

function safeProbeResult(result, slowAfterMs) {
  const successful = result?.state === "online" || result?.state === "degraded";
  const heartbeat = result?.lastHeartbeatAt == null ? null : new Date(result.lastHeartbeatAt);
  if (!successful || !Number.isSafeInteger(result.latencyMs) || result.latencyMs < 0 ||
      !Number.isSafeInteger(result.uptimeSeconds) || result.uptimeSeconds < 0 ||
      heartbeat === null || !Number.isFinite(heartbeat.getTime())) {
    return {
      state: "offline", lastHeartbeatAt: null, latencyMs: null, uptimeSeconds: null,
      failureReason: SAFE_FAILURE_REASONS.has(result?.failureReason) ? result.failureReason : "probe-error",
    };
  }
  return {
    state: result.latencyMs >= slowAfterMs ? "degraded" : "online",
    // Retain the observation if the wall clock moved backward. The atomic
    // writer rejects a heartbeat after checkedAt; it must not be made earlier.
    lastHeartbeatAt: heartbeat.toISOString(),
    latencyMs: result.latencyMs,
    uptimeSeconds: result.uptimeSeconds,
  };
}

/** Only genuine local observations are submitted to the existing atomic writer. */
export function createLocalHealthMonitor({
  healthUrl,
  connectionString,
  prisma,
  writeSnapshot,
  intervalMs = 10_000,
  timeoutMs = 2_000,
  slowAfterMs = 500,
  logger = console,
  probes,
  now = () => new Date(),
  setTimeoutFn = setTimeout,
  clearTimeoutFn = clearTimeout,
} = {}) {
  const backendProbe = probes?.backend ?? createHttpHealthProbe({ healthUrl, timeoutMs, slowAfterMs, now });
  const databaseProbe = probes?.database ?? createDatabaseHealthProbe({ connectionString, timeoutMs, slowAfterMs, now });
  let running = false;
  let stopped = false;
  let generation = 0;
  let timer = null;
  let inFlight = null;
  let lastStorageFailure = null;
  const lastProbeReports = new Map();

  function log(level, message) {
    try {
      logger?.[level]?.(message);
    } catch {
      // A logger must never prevent the next real probe or graceful shutdown.
    }
  }

  function reportProbe(code, result) {
    const report = `${result.state}:${result.failureReason ?? ""}`;
    const previous = lastProbeReports.get(code);
    if (previous !== report) {
      if (result.state !== "online") {
        const storageGap = code === "database" && result.state === "offline"
          ? " Skipping persistence; outage history remains a gap until fresh probes can be saved."
          : "";
        log("warn", `Local health monitor: ${code} ${result.state}${result.failureReason ? ` (${result.failureReason})` : ""}.${storageGap}`);
      } else if (previous !== undefined) {
        log("info", `Local health monitor: ${code} recovered.`);
      }
      lastProbeReports.set(code, report);
    }
  }

  function reportStorageFailure(reason) {
    if (reason !== lastStorageFailure) {
      if (reason !== "database-offline") log("warn", reason === "seed-unavailable"
          ? "Local health monitor: both active global subsystem seeds and an existing robot are required; skipping persistence."
          : "Local health monitor: status persistence failed; retrying with fresh probes next cycle.");
      lastStorageFailure = reason;
    }
  }

  async function performCycle(token) {
    if (stopped || token !== generation) return { status: "stopped" };
    const observations = await Promise.allSettled([
      Promise.resolve().then(backendProbe),
      Promise.resolve().then(databaseProbe),
    ]);
    if (stopped || token !== generation) return { status: "stopped" };
    const checkedAt = new Date(now());
    const results = observations.map((observation) => safeProbeResult(
      observation.status === "fulfilled" ? observation.value : null, slowAfterMs,
    ));
    results.forEach((result, index) => reportProbe(MANAGED_LOCAL_SUBSYSTEM_CODES[index], result));
    // This database stores its own health. Never manufacture an offline sample
    // later: unavailable storage leaves a gap, then genuine new evidence resumes.
    if (results[1].state === "offline") {
      reportStorageFailure("database-offline");
      return { status: "database-offline", checkedAt: checkedAt.toISOString(), failureReason: results[1].failureReason };
    }
    const { subsystems, robot } = await prisma.$transaction(async (transaction) => {
      await transaction.$queryRaw`SELECT set_config('statement_timeout', ${String(timeoutMs)}, true)`;
      const subsystems = await transaction.subsystem.findMany({
        where: { code: { in: [...MANAGED_LOCAL_SUBSYSTEM_CODES] } },
        select: { code: true, robotId: true, isActive: true },
      });
      const robot = await transaction.robot.findFirst({
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { id: true },
      });
      return { subsystems, robot };
    }, { maxWait: timeoutMs, timeout: timeoutMs + 1_000 });
    if (stopped || token !== generation) return { status: "stopped" };
    const validSeeds = subsystems.length === MANAGED_LOCAL_SUBSYSTEM_CODES.length &&
      MANAGED_LOCAL_SUBSYSTEM_CODES.every((code) => subsystems.some((subsystem) =>
        subsystem.code === code && subsystem.isActive === true && subsystem.robotId === null));
    if (!robot || !validSeeds) {
      reportStorageFailure("seed-unavailable");
      return { status: "seed-unavailable", checkedAt: checkedAt.toISOString() };
    }
    const snapshot = await writeSnapshot(robot.id, {
      checkedAt: checkedAt.toISOString(),
      subsystems: results.map(({ failureReason: _reason, ...result }, index) => ({
        code: MANAGED_LOCAL_SUBSYSTEM_CODES[index], ...result,
      })),
    });
    if (lastStorageFailure !== null) {
      log("info", "Local health monitor: persistence recovered; saving fresh observations.");
      lastStorageFailure = null;
    }
    return { status: "written", checkedAt: checkedAt.toISOString(), snapshot };
  }

  function runCycle() {
    if (stopped) return Promise.resolve({ status: "stopped" });
    if (inFlight !== null) return inFlight;
    const token = generation;
    const operation = performCycle(token).catch(() => {
      if (stopped || token !== generation) return { status: "stopped" };
      reportStorageFailure("persistence-failed");
      return { status: "persistence-failed", failureReason: "storage-error" };
    });
    inFlight = operation.finally(() => { inFlight = null; });
    return inFlight;
  }

  async function loop(token) {
    if (!running || stopped || token !== generation) return;
    try {
      await runCycle();
      if (!running || stopped || token !== generation) return;
      timer = setTimeoutFn(() => {
        timer = null;
        void loop(token);
      }, intervalMs);
      timer?.unref?.();
    } catch {
      if (!running || stopped || token !== generation) return;
      running = false;
      log("warn", "Local health monitor: scheduling failed.");
    }
  }

  function start() {
    if (running) return;
    running = true;
    stopped = false;
    generation += 1;
    void loop(generation);
  }

  async function stop() {
    running = false;
    stopped = true;
    generation += 1;
    if (timer !== null) {
      clearTimeoutFn(timer);
      timer = null;
    }
    if (inFlight !== null) await inFlight;
  }

  return { start, stop, runCycle };
}
