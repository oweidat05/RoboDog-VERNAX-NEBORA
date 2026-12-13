(function initializeSystemStatusData(global) {
  const state = {
    robot: null,
    response: null,
    isLoading: false,
    error: null,
    hasLoaded: false,
  };

  const listeners = new Set();
  const REFRESH_INTERVAL_MS = 10_000;
  let generation = 0;
  let lastRequestedAt = null;
  let accessBlocked = false;
  let started = false;
  let isRefreshing = false;
  let refreshQueued = false;
  let unsubscribeRobotData = null;
  function getSnapshot() {
    return {
      ...state,
      error: state.error ? { ...state.error } : null,
    };
  }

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
        console.error("System status subscriber failed:", error);
      }
    }
  }
  function setRobot(robot) {
    const nextRobot = robot ?? null;
    const robotChanged = state.robot?.id !== nextRobot?.id;

    state.robot = nextRobot;

    if (!robotChanged) {
      return false;
    }

    generation += 1;
    lastRequestedAt = null;

    state.response = null;
    state.isLoading = false;
    state.error = null;
    state.hasLoaded = false;

    notify();

    return true;
  }
  async function loadSystemStatus() {
    const robotId = state.robot?.id;

    if (!robotId || accessBlocked) {
      return;
    }

    const requestGeneration = generation;

    const isCurrent = () => {
      return requestGeneration === generation && robotId === state.robot?.id;
    };

    state.isLoading = true;
    state.error = null;
    notify();

    try {
      const access = await global.AegironPageAccess?.ready;

      if (!isCurrent()) {
        return;
      }

      if (!access?.allowed) {
        const error = new Error("Page access was not granted.");
        error.status = 403;
        throw error;
      }

      lastRequestedAt = Date.now();

      const response =
        await global.aegironRobotApi.getRobotSystemStatus(robotId);

      if (!isCurrent()) {
        return;
      }

      if (response === null) {
        const error = new Error("Authentication required.");
        error.status = 401;
        throw error;
      }

      if (response.robot?.id !== robotId) {
        throw new Error("System status belongs to a different robot.");
      }

      state.response = response;
    } catch (error) {
      if (isCurrent()) {
        state.response = null;
        state.error = global.aegironRobotApi.normalizeDataError(error, "Could not load system status.");

        if (error?.status === 401 || error?.status === 403) {
          accessBlocked = true;
        }
      }
    } finally {
      if (isCurrent()) {
        state.isLoading = false;
        state.hasLoaded = true;
        notify();
      }
    }
  }
  async function refresh(queueIfBusy = false) {
    if (!started || accessBlocked || !state.robot) {
      return;
    }

    if (isRefreshing) {
      if (queueIfBusy) {
        refreshQueued = true;
      }

      return;
    }

    isRefreshing = true;

    try {
      do {
        refreshQueued = false;

        await loadSystemStatus();
      } while (refreshQueued && started && !accessBlocked && state.robot);
    } finally {
      isRefreshing = false;
    }
  }
  function receiveRobotSnapshot(snapshot) {
    if (!started) {
      return;
    }

    const robotChanged = setRobot(snapshot.robot);

    if (robotChanged) {
      refreshQueued = false;
    }

    if (
      !state.robot ||
      accessBlocked ||
      !snapshot.hasLoaded ||
      snapshot.isLoading
    ) {
      return;
    }

    const needsFirstRequest = lastRequestedAt === null;

    const refreshDue =
      needsFirstRequest || Date.now() - lastRequestedAt >= REFRESH_INTERVAL_MS;

    if (refreshDue) {
      void refresh(needsFirstRequest).catch((error) => {
        console.error("Could not refresh system status:", error);
      });
    }
  }
  function start() {
    if (started || accessBlocked) {
      return;
    }

    const data = global.aegironRobotData;

    if (!data) {
      throw new Error("Robot data manager is unavailable.");
    }

    started = true;

    unsubscribeRobotData = data.subscribe(receiveRobotSnapshot);

    receiveRobotSnapshot(data.getSnapshot());

    data.start();
  }

  function stop() {
    if (!started) {
      return;
    }

    started = false;
    generation += 1;
    refreshQueued = false;
    lastRequestedAt = null;

    unsubscribeRobotData?.();
    unsubscribeRobotData = null;

    state.robot = null;
    state.response = null;
    state.isLoading = false;
    state.error = null;
    state.hasLoaded = false;

    notify();
  }
  global.aegironSystemStatusData = Object.freeze({
    getSnapshot,
    subscribe,
    start,
    stop,
  });
})(window);
