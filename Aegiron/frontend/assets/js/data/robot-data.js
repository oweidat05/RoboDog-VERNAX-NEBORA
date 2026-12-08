(function initializeRobotData(global) {
  const state = {
    robots: [],
    robot: null,
    telemetry: null,
    freshness: null,
    isLoading: false,
    error: null,
    hasLoaded: false,
  };
  const listeners = new Set();
  function getSnapshot() {
    return {
      ...state,
      error: state.error ? { ...state.error } : null,
    };
  }
  const REFRESH_INTERVAL_MS = 5_000;
  let refreshTimer = null;
  let selectedRobotId = null;
  let generation = 0;
  let isRefreshing = false;
  let refreshQueued = false;
  let accessBlocked = false;
  function subscribe(listener) {
    if (typeof listener !== "function") {
      throw new TypeError("Subscriber must be a function.");
    }

    listeners.add(listener);

    return function unsubscribe() {
      listeners.delete(listener);
    };
  }
  function notify() {
    for (const listener of [...listeners]) {
      try {
        listener(getSnapshot());
      } catch (error) {
        console.error("Robot data subscriber failed:", error);
      }
    }
  }
  async function refresh(queueIfBusy = false) {
    if (refreshTimer === null || accessBlocked) return;
    if (isRefreshing) {
      if (queueIfBusy) refreshQueued = true;
      return;
    }

    isRefreshing = true;
    const requestGeneration = generation;
    const isCurrent = () => requestGeneration === generation && refreshTimer !== null;
    let robotListLoaded = false;
    state.isLoading = true;
    state.error = null;
    notify();

    try {
      const access = await global.AegironPageAccess?.ready;
      if (!isCurrent()) return;

      if (!access?.allowed) {
        const error = new Error("Page access was not granted.");
        error.status = 403;
        throw error;
      }

      const robots = await global.aegironRobotApi.getRobots({ throwOnUnauthorized: true });
      if (!isCurrent()) return;
      robotListLoaded = true;

      const robot =
        robots.find((item) => item.id === (selectedRobotId ?? state.robot?.id)) ??
        robots[0] ?? null;

      if (robot?.id !== state.robot?.id) {
        state.telemetry = null;
        state.freshness = null;
      }
      state.robots = robots;
      state.robot = robot;
      selectedRobotId = robot?.id ?? null;
      notify();
      if (!isCurrent()) return;

      const response = robot
        ? await global.aegironRobotApi.getLatestRobotTelemetry(robot.id)
        : null;
      if (!isCurrent()) return;

      if (robot && response === null) {
        const error = new Error("Telemetry response is unavailable.");
        error.status = 401;
        throw error;
      }

      state.robots = robots;
      state.robot = robot;
      state.telemetry = response?.telemetry ?? null;
      state.freshness = response?.freshness ?? null;
      state.hasLoaded = true;
    } catch (error) {
      if (!isCurrent()) return;
      if (!robotListLoaded || error?.status === 401 || error?.status === 403) {
        state.robots = [];
        state.robot = null;
      }
      state.telemetry = null;
      state.freshness = null;
      state.error = global.aegironRobotApi.normalizeDataError(error, "Unable to load robot data.");
      state.hasLoaded = true;
      if (error?.status === 401 || error?.status === 403) {
        accessBlocked = true;
        global.clearInterval(refreshTimer);
        refreshTimer = null;
        refreshQueued = false;
      }
    } finally {
      isRefreshing = false;
      state.isLoading = false;
      notify();
      if (refreshQueued && refreshTimer !== null) {
        refreshQueued = false;
        void refresh();
      }
    }
  }
  function start() {
    if (refreshTimer !== null || accessBlocked) {
      return;
    }

    refreshTimer = global.setInterval(() => {
      void refresh();
    }, REFRESH_INTERVAL_MS);

    void refresh(true);
  }

  function stop() {
    if (refreshTimer === null) {
      return;
    }

    global.clearInterval(refreshTimer);
    refreshTimer = null;
    generation += 1;
    refreshQueued = false;
    state.isLoading = false;
    notify();
  }

  function selectRobot(robotId) {
    if (accessBlocked) return;
    const nextId = typeof robotId === "string" ? robotId.trim() || null : null;
    if (nextId === selectedRobotId) return;
    selectedRobotId = nextId;
    generation += 1;
    state.robot = state.robots.find((robot) => robot.id === nextId) ?? null;
    state.telemetry = null;
    state.freshness = null;
    state.error = null;
    state.hasLoaded = false;
    notify();
    void refresh(true);
  }
  global.aegironRobotData = Object.freeze({
    getSnapshot,
    subscribe,
    start,
    stop,
    selectRobot,
  });
})(window);
