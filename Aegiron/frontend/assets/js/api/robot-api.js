(function initializeRobotApi(global) {
  const API_REQUEST_TIMEOUT_MS = 8 * 1000;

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

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        const error = new Error(
          data?.error?.message || `Request failed (${response.status}).`,
        );

        error.status = response.status;
        throw error;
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

    return Array.isArray(data?.robots) ? data.robots : [];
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

    return data;
  }
  async function getRobotHeartbeatHistory(robotId) {
    const encodedRobotId = encodeRobotId(robotId);

    const data = await getJson(
      `/robots/${encodedRobotId}/system-status/heartbeat`,
    );

    return data;
  }
  async function getLatestRobotTelemetry(robotId) {
    const encodedRobotId = encodeRobotId(robotId);

    const data = await getJson(`/robots/${encodedRobotId}/telemetry/latest`);

    return data;
  }
  global.aegironRobotApi = Object.freeze({
    getRobots,
    getRobotSystemStatus,
    getRobotHeartbeatHistory,
    getLatestRobotTelemetry,
  });
})(window);
