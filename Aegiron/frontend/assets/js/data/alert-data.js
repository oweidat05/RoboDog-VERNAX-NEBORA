(function initializeAlertData(global) {
  const defaults = () => ({ page: 1, pageSize: 3, status: "", confidence: "", search: "", range: "" });
  const state = { robotId: null, response: null, error: null, isLoading: false, autoRefresh: true, query: defaults() };
  const listeners = new Set();
  let unsubscribe = null, timer = null, generation = 0, active = false, queued = false, blocked = false;
  function getSnapshot() {
    return { ...state, query: { ...state.query }, response: state.response ? structuredClone(state.response) : null,
      error: state.error ? { ...state.error } : null };
  }
  function notify() {
    for (const listener of [...listeners]) {
      try { listener(getSnapshot()); } catch (error) { console.error("Alert subscriber failed", error); }
    }
  }
  function subscribe(listener) {
    if (typeof listener !== "function") throw TypeError("Subscriber must be a function.");
    listeners.add(listener); return () => listeners.delete(listener);
  }
  async function refresh(queue = false) {
    if (timer === null || !state.robotId || blocked) return;
    if (active) { if (queue) queued = true; return; }
    active = true; const version = generation, robotId = state.robotId;
    const current = () => version === generation && timer !== null;
    state.isLoading = true; state.error = null; notify();
    try {
      const access = await global.AegironPageAccess?.ready;
      if (!current()) return;
      if (!access?.allowed) throw Object.assign(Error("Page access denied"), { status: 403 });
      const response = await global.aegironRobotApi.getRobotAlerts(robotId, { ...state.query });
      if (!current()) return;
      if (response === null) throw Object.assign(Error("Authentication required"), { status: 401 });
      state.response = response;
    } catch (error) {
      if (!current()) return;
      state.response = null;
      state.error = global.aegironRobotApi.normalizeDataError(error, "Unable to load alerts.");
      if ([401, 403].includes(state.error.status)) { blocked = true; state.robotId = null; }
    } finally {
      active = false;
      if (current()) { state.isLoading = false; notify(); }
      if (queued) { queued = false; void refresh(); }
    }
  }
  function receiveRobot(snapshot) {
    if ([401, 403].includes(snapshot.error?.status)) {
      generation++; blocked = true; state.robotId = null; state.response = null;
      state.error = global.aegironRobotApi.normalizeDataError(snapshot.error, "Unable to load robot data.");
      state.isLoading = false; notify(); return;
    }
    // Routine robot updates cannot clear a denied alert session or revive its selection.
    if (blocked) return;
    const robotId = snapshot.robot?.id ?? null;
    if (state.robotId === robotId) return;
    generation++; state.robotId = robotId; state.response = null; state.error = null;
    state.isLoading = false; state.query.page = 1; notify();
    if (robotId) void refresh(true);
  }
  function setQuery(changes) {
    if (blocked) return;
    const next = { ...state.query, ...changes };
    if (JSON.stringify(next) === JSON.stringify(state.query)) return;
    generation++; state.query = next; state.response = null; state.error = null; state.isLoading = false;
    notify(); void refresh(true);
  }
  function start() {
    if (timer !== null) return;
    blocked = false;
    timer = global.setInterval(() => { if (state.autoRefresh) void refresh(); }, 10000);
    unsubscribe = global.aegironRobotData.subscribe(receiveRobot);
    receiveRobot(global.aegironRobotData.getSnapshot());
    global.aegironRobotData.start();
  }
  function stop() {
    if (timer === null) return;
    generation++; global.clearInterval(timer); timer = null; unsubscribe?.(); unsubscribe = null;
    queued = false; state.robotId = null; state.response = null; state.error = null; state.isLoading = false; notify();
  }
  function setAutoRefresh(value) { state.autoRefresh = Boolean(value); notify(); if (value) void refresh(); }
  global.aegironAlertData = Object.freeze({ getSnapshot, subscribe, start, stop, refresh, setQuery, setAutoRefresh });
})(window);
