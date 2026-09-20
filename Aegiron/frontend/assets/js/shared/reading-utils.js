(function initializeReadingUtils(global) {
  function getFreshReading(response, group, field) {
    const value = response?.telemetry?.[group]?.[field];

    const metadata = response?.telemetry?.fieldMetadata?.[group]?.[field];

    const maximumAge = response?.freshness?.staleAfterMs;

    const measuredAt = Math.min(
      Date.parse(metadata?.observedAt),
      Date.parse(metadata?.receivedAt),
    );

    if (
      !Number.isFinite(value) ||
      metadata?.isStale !== false ||
      !Number.isFinite(measuredAt) ||
      !Number.isFinite(maximumAge) ||
      maximumAge <= 0 ||
      Date.now() - measuredAt >= maximumAge
    ) {
      return null;
    }

    return value;
  }

  function getCommunicationState(value) {
    const valid = Number.isFinite(value) && value >= 0 && value <= 100;
    const level = !valid
      ? "no-data"
      : value >= 75
        ? "strong"
        : value >= 40
          ? "fair"
          : value > 0
            ? "weak"
            : "zero";
    const labels = {
      "no-data": "No Data",
      strong: "Strong",
      fair: "Fair",
      weak: "Weak",
      zero: "No Signal",
    };
    const colors = {
      "no-data": "#778ba3",
      strong: "#20d866",
      fair: "#f4c542",
      weak: "#f08a2b",
      zero: "#ef3340",
    };
    return { level, label: labels[level], color: colors[level] };
  }
  function normalizeHealthState(state) {
    const allowedStates = ["online", "degraded", "offline", "no-data"];

    return allowedStates.includes(state) ? state : "no-data";
  }
  function getFreshHealthState(subsystem, freshness, now = Date.now()) {
    const status = normalizeHealthState(subsystem?.status);
    const maximumAge = freshness?.staleAfterMs;

    if (
      status === "no-data" ||
      subsystem?.isStale !== false ||
      !Number.isFinite(maximumAge) ||
      maximumAge <= 0 ||
      !Number.isFinite(now)
    ) {
      return "no-data";
    }

    const timestamps = [Date.parse(subsystem.checkedAt)];

    if (subsystem.receivedAt != null) {
      timestamps.push(Date.parse(subsystem.receivedAt));
    }

    if (
      (status === "online" || status === "degraded") &&
      subsystem.lastHeartbeatAt != null
    ) {
      timestamps.push(Date.parse(subsystem.lastHeartbeatAt));
    }

    const isExpired = timestamps.some((timestamp) => {
      return !Number.isFinite(timestamp) || now - timestamp >= maximumAge;
    });

    return isExpired ? "no-data" : status;
  }
  global.aegironReadings = Object.freeze({
    getFreshReading,
    getCommunicationState,
    normalizeHealthState,
    getFreshHealthState,
  });
})(window);
