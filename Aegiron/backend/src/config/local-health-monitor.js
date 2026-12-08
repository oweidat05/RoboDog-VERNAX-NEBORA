function readInteger(environment, name, fallback, minimum, maximum) {
  const raw = environment[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new Error(`${name} must be an integer between ${minimum} and ${maximum}.`);
  }
  return value;
}

export function readLocalHealthMonitorConfig(environment = process.env) {
  const enabled = environment.HEALTH_MONITOR_ENABLED?.trim().toLowerCase() || "true";
  if (enabled !== "true" && enabled !== "false") {
    throw new Error("HEALTH_MONITOR_ENABLED must be true or false.");
  }
  const timeoutMs = readInteger(environment, "HEALTH_MONITOR_TIMEOUT_MS", 2000, 100, 5000);
  return {
    enabled: enabled === "true",
    intervalMs: readInteger(environment, "HEALTH_MONITOR_INTERVAL_MS", 10_000, 1000, 30_000),
    timeoutMs,
    slowAfterMs: readInteger(environment, "HEALTH_MONITOR_SLOW_AFTER_MS", Math.min(500, timeoutMs), 1, timeoutMs),
  };
}
