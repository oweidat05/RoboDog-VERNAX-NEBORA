(function initializeSlamMapData(global) {
  if (global.aegironSlamMapData) return;

  const state = { robot: null, response: null, isLoading: false, error: null, hasLoaded: false };
  const listeners = new Set();
  const REFRESH_INTERVAL_MS = 10_000;
  let generation = 0;
  let started = false;
  let accessBlocked = false;
  let isRefreshing = false;
  let refreshQueued = false;
  let robotReady = false;
  let lastRequestedAt = null;
  let timer = null;
  let unsubscribeRobotData = null;

  function getSnapshot() {
    return Object.freeze({ ...state, error: state.error ? Object.freeze({ ...state.error }) : null, accessBlocked });
  }
  function subscribe(listener) {
    if (typeof listener !== "function") throw new TypeError("Subscriber must be a function.");
    listeners.add(listener);
    return () => listeners.delete(listener);
  }
  function notify() {
    for (const listener of [...listeners]) {
      try { listener(getSnapshot()); }
      catch (error) { console.error("SLAM map subscriber failed:", error); }
    }
  }
  function copyResponse(response) {
    const map = response.map;
    return Object.freeze({
      map: map === null ? null : Object.freeze({
        id: map.id, robotId: map.robotId, source: map.source, messageId: map.messageId,
        observedAt: map.observedAt, receivedAt: map.receivedAt, frameId: map.frameId,
        width: map.width, height: map.height, resolutionM: map.resolutionM,
        origin: Object.freeze({ ...map.origin }),
        cells: Object.freeze([...map.cells]),
        robotPose: map.robotPose === null ? null : Object.freeze({ ...map.robotPose }),
        isStale: map.isStale,
      }),
      freshness: Object.freeze({ ...response.freshness }),
    });
  }
  function clearState() {
    state.response = null;
    state.isLoading = false;
    state.error = null;
    state.hasLoaded = false;
  }
  async function load() {
    const robotId = state.robot?.id;
    const requestGeneration = generation;
    const isCurrent = () => started && generation === requestGeneration && state.robot?.id === robotId;
    state.isLoading = true;
    state.error = null;
    notify();
    try {
      const access = await global.AegironPageAccess?.ready;
      if (!isCurrent()) return;
      if (!access?.allowed) throw Object.assign(new Error("Page access was not granted."), { status: 403 });
      lastRequestedAt = Date.now();
      const response = await global.aegironRobotApi.getRobotSlamMap(robotId);
      if (!isCurrent()) return;
      if (response === null) throw Object.assign(new Error("Authentication required."), { status: 401 });
      if (response.map !== null && response.map?.robotId !== robotId) {
        throw new Error("SLAM map belongs to a different robot.");
      }
      state.response = copyResponse(response);
    } catch (error) {
      if (isCurrent()) {
        state.response = null;
        state.error = global.aegironRobotApi.normalizeDataError(error, "Could not load the SLAM map.");
        if ([401, 403].includes(error?.status)) {
          accessBlocked = true;
          refreshQueued = false;
          global.clearInterval(timer);
          timer = null;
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
  async function refresh(queueIfBusy = true) {
    if (!started || accessBlocked || !state.robot || !robotReady) return;
    if (isRefreshing) {
      if (queueIfBusy) refreshQueued = true;
      return;
    }
    isRefreshing = true;
    try {
      do {
        refreshQueued = false;
        await load();
      } while (refreshQueued && started && !accessBlocked && state.robot && robotReady);
    } finally { isRefreshing = false; }
  }
  function receiveRobotSnapshot(snapshot) {
    if (!started) return;
    const robotChanged = state.robot?.id !== snapshot.robot?.id;
    state.robot = snapshot.robot ? Object.freeze({ ...snapshot.robot }) : null;
    robotReady = Boolean(snapshot.hasLoaded && !snapshot.isLoading);
    if (robotChanged) {
      generation++;
      lastRequestedAt = null;
      refreshQueued = false;
      clearState();
      notify();
    }
    if (robotReady && state.robot && !accessBlocked && lastRequestedAt === null) void refresh();
  }
  function start() {
    if (started || accessBlocked) return;
    const data = global.aegironRobotData;
    if (!data) throw new Error("Robot data manager is unavailable.");
    started = true;
    timer = global.setInterval(() => {
      if (lastRequestedAt === null || Date.now() - lastRequestedAt >= REFRESH_INTERVAL_MS) void refresh(false);
    }, REFRESH_INTERVAL_MS);
    unsubscribeRobotData = data.subscribe(receiveRobotSnapshot);
    receiveRobotSnapshot(data.getSnapshot());
    data.start();
  }
  function stop() {
    if (!started) return;
    started = false;
    generation++;
    refreshQueued = false;
    robotReady = false;
    lastRequestedAt = null;
    global.clearInterval(timer);
    timer = null;
    unsubscribeRobotData?.();
    unsubscribeRobotData = null;
    state.robot = null;
    clearState();
    notify();
  }
  global.aegironSlamMapData = Object.freeze({ getSnapshot, subscribe, start, stop, refresh });
})(window);
