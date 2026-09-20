(function initializeRobotApi(global) {
  const API_REQUEST_TIMEOUT_MS = 8 * 1000;

  function createInvalidResponseError(message, code) {
    const error = new Error(message);

    error.name = "InvalidResponseError";
    error.code = code;
    return error;
  }

  function isResponseObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }

  function getApiBaseUrl() {
    const host = global.location.hostname || "127.0.0.1";

    return `http://${host}:3000/api`;
  }

  async function getJson(path) {
    const abortController = new global.AbortController();

    const timeoutId = global.setTimeout(() => {
      abortController.abort();
    }, API_REQUEST_TIMEOUT_MS);

    try {
      const response = await global.fetch(`${getApiBaseUrl()}${path}`, {
        method: "GET",
        credentials: "include",
        cache: "no-store",
        signal: abortController.signal,
      });

      if (response.status === 401) {
        global.location.href = "index.html";
        return null;
      }

      let data = null;

      try {
        data = await response.json();
      } catch (error) {
        if (error?.name === "AbortError") {
          throw error;
        }

        if (response.ok) {
          throw createInvalidResponseError(
            "The backend returned an invalid JSON response.",
            "INVALID_JSON_RESPONSE",
          );
        }
      }

      if (!response.ok) {
        const error = new Error(
          data?.error?.message || `Request failed (${response.status}).`,
        );

        error.status = response.status;
        throw error;
      }

      if (!isResponseObject(data)) {
        throw createInvalidResponseError(
          "The backend returned an invalid JSON response.",
          "INVALID_JSON_RESPONSE",
        );
      }

      return data;
    } catch (error) {
      if (error?.name === "AbortError") {
        const timeoutError = new Error("The backend request timed out.");

        timeoutError.name = "TimeoutError";
        timeoutError.code = "REQUEST_TIMEOUT";
        throw timeoutError;
      }

      throw error;
    } finally {
      global.clearTimeout(timeoutId);
    }
  }

  async function getRobots() {
    const data = await getJson("/robots");

    if (data === null) {
      return [];
    }

    if (!Array.isArray(data.robots)) {
      throw createInvalidResponseError(
        "The backend returned an invalid robots response.",
        "INVALID_ROBOTS_RESPONSE",
      );
    }

    return data.robots;
  }
  function encodeRobotId(robotId) {
    if (typeof robotId !== "string" || robotId.trim().length === 0) {
      throw new Error("Robot ID is required.");
    }

    return encodeURIComponent(robotId.trim());
  }
  async function getRobotSystemStatus(robotId) {
    const encodedRobotId = encodeRobotId(robotId);

    const data = await getJson(`/robots/${encodedRobotId}/system-status`);

    if (data === null) {
      return null;
    }

    if (
      !isResponseObject(data.robot) ||
      !isResponseObject(data.freshness) ||
      !Array.isArray(data.subsystems) ||
      !Array.isArray(data.events)
    ) {
      throw createInvalidResponseError(
        "The backend returned an invalid system status response.",
        "INVALID_SYSTEM_STATUS_RESPONSE",
      );
    }

    return data;
  }
  async function getRobotHeartbeatHistory(robotId) {
    const encodedRobotId = encodeRobotId(robotId);

    const data = await getJson(
      `/robots/${encodedRobotId}/system-status/heartbeat`,
    );

    if (data === null) {
      return null;
    }

    if (
      typeof data.windowStart !== "string" ||
      typeof data.windowEnd !== "string" ||
      !Array.isArray(data.subsystems)
    ) {
      throw createInvalidResponseError(
        "The backend returned an invalid heartbeat response.",
        "INVALID_HEARTBEAT_RESPONSE",
      );
    }

    return data;
  }
  async function getLatestRobotTelemetry(robotId) {
    const encodedRobotId = encodeRobotId(robotId);

    const data = await getJson(`/robots/${encodedRobotId}/telemetry/latest`);

    if (data === null) {
      return null;
    }

    if (
      !Object.hasOwn(data, "telemetry") ||
      (data.telemetry !== null && !isResponseObject(data.telemetry))
    ) {
      throw createInvalidResponseError(
        "The backend returned an invalid telemetry response.",
        "INVALID_TELEMETRY_RESPONSE",
      );
    }

    return data;
  }
  async function getRobotTelemetryHistory(robotId, range = "1h", rate = "1") {
    const encodedRobotId = encodeRobotId(robotId);
    const query = new URLSearchParams({ range, rate });

    const data = await getJson(
      `/robots/${encodedRobotId}/telemetry/history?${query}`,
    );

    if (data === null) {
      return null;
    }

    if (
      !Array.isArray(data.samples) ||
      typeof data.windowStart !== "string" ||
      typeof data.windowEnd !== "string" ||
      !Number.isFinite(data.effectiveBucketSeconds) ||
      data.effectiveBucketSeconds <= 0
    ) {
      throw createInvalidResponseError(
        "The backend returned an invalid telemetry history response.",
        "INVALID_TELEMETRY_HISTORY_RESPONSE",
      );
    }

    return data;
  }
  async function getRobotTelemetrySamples(
    robotId,
    range = "1h",
    page = 1,
    pageSize = 50,
    snapshot = null,
  ) {
    const encodedRobotId = encodeRobotId(robotId);

    const query = new URLSearchParams({
      range,
      page: String(page),
      pageSize: String(pageSize),
    });

    if (snapshot !== null) {
      query.set("snapshot", snapshot);
    }

    const data = await getJson(
      `/robots/${encodedRobotId}/telemetry/samples?${query}`,
    );

    if (data === null) {
      return null;
    }

    if (
      !Array.isArray(data.samples) ||
      !Number.isInteger(data.page) ||
      data.page < 1 ||
      !Number.isInteger(data.pageSize) ||
      data.pageSize < 1 ||
      !Number.isInteger(data.totalCount) ||
      data.totalCount < 0 ||
      !Number.isInteger(data.totalPages) ||
      data.totalPages < 0 ||
      typeof data.snapshot !== "string" ||
      data.snapshot.length === 0 ||
      typeof data.windowStart !== "string" ||
      typeof data.windowEnd !== "string"
    ) {
      throw createInvalidResponseError(
        "The backend returned an invalid telemetry samples response.",
        "INVALID_TELEMETRY_SAMPLES_RESPONSE",
      );
    }

    return data;
  }
  global.aegironRobotApi = Object.freeze({
    getRobots,
    getRobotSystemStatus,
    getRobotHeartbeatHistory,
    getLatestRobotTelemetry,
    getRobotTelemetryHistory,
    getRobotTelemetrySamples,
  });
})(window);
