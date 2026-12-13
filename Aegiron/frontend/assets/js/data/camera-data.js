(function initializeCameraData(global) {
  const state = {
    robotId: null,
    cameras: [],
    isLoading: false,
    error: null,
    hasLoaded: false,
  };
  const listeners = new Set();
  let generation = 0;
    let unsubscribeRobotData = null;
  function getSnapshot() {
    return {
      ...state,
      error: state.error ? { ...state.error } : null,
      cameras: state.cameras.map((camera) => ({
        ...camera,
      })),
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
        console.error("Camera data subscriber failed:", error);
      }
    }
  }
  function setRobot(robotId) {
    if (state.robotId === robotId) {
      return false;
    }

    generation += 1;

    state.robotId = robotId;
    state.cameras = [];
    state.isLoading = false;
    state.error = null;
    state.hasLoaded = false;

    notify();

    return true;
  }
  async function loadCameras() {
    const robotId = state.robotId;

    if (!robotId) {
      return;
    }

    const requestGeneration = generation;

    const isCurrent = () => {
      return requestGeneration === generation && robotId === state.robotId;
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
      const cameras = await global.aegironRobotApi.getRobotCameras(robotId);

      if (!isCurrent()) {
        return;
      }

      if (cameras === null) {
        const error = new Error("Authentication required.");
        error.status = 401;
        throw error;
      }

      state.cameras = cameras;
      state.hasLoaded = true;
    } catch (error) {
      if (!isCurrent()) {
        return;
      }

      state.cameras = [];
      state.error = global.aegironRobotApi.normalizeDataError(error, "Could not load cameras.");
      state.hasLoaded = true;
    } finally {
      if (isCurrent()) {
        state.isLoading = false;
        notify();
      }
    }
  }
    function receiveRobotSnapshot(snapshot) {
    const robotId = snapshot.robot?.id ?? null;

    setRobot(robotId);

    if (
      !state.robotId ||
      state.isLoading ||
      state.hasLoaded
    ) {
      return;
    }

    void loadCameras();
  }
    function start() {
    if (unsubscribeRobotData !== null) {
      return;
    }

    const robotData = global.aegironRobotData;

    if (!robotData) {
      throw new Error("Robot data manager is unavailable.");
    }

    unsubscribeRobotData =
      robotData.subscribe(receiveRobotSnapshot);

    receiveRobotSnapshot(robotData.getSnapshot());

    robotData.start();
  }
    function stop() {
    if (unsubscribeRobotData === null) {
      return;
    }

    unsubscribeRobotData();
    unsubscribeRobotData = null;

    generation += 1;

    state.robotId = null;
    state.cameras = [];
    state.isLoading = false;
    state.error = null;
    state.hasLoaded = false;

    notify();
  }
    async function refresh() {
    if (
      unsubscribeRobotData === null ||
      !state.robotId ||
      state.isLoading
    ) {
      return;
    }

    await loadCameras();
  }
    global.aegironCameraData = Object.freeze({
    getSnapshot,
    subscribe,
    start,
    stop,
    refresh,
  });
})(window);
