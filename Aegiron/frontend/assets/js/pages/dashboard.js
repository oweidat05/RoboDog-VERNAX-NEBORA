const dashboardState = {
  robot: null,
  telemetry: null,
  freshness: null,
  isLoading: false,
  error: null,
  history: null,
  historyError: null,
  range: "1h",
  rate: "1",
  systemStatus: null,
  systemStatusError: null,
};
let dashboardHistoryVersion = 0;
let isDashboardHistoryRefreshing = false;
let hasPendingDashboardHistoryRefresh = false;
function renderDashboardHistory() {
  const panel = document.querySelector('[data-chart="orientation"]');

  window.aegironTelemetryHistory.renderOrientationHistory(
    panel,
    dashboardState.history,
    dashboardState.historyError,
  );
}
async function loadDashboardHistory() {
  const robotId = dashboardState.robot?.id;

  if (!robotId) {
    return;
  }

  const version = dashboardHistoryVersion;
  const range = dashboardState.range;
  const rate = dashboardState.rate;

  let history = null;
  let historyError = null;

  try {
    history = await window.aegironRobotApi.getRobotTelemetryHistory(
      robotId,
      range,
      rate,
    );

    if (history === null) {
      historyError = "History unavailable.";
    }
  } catch {
    historyError = "Could not load telemetry history.";
  }

  if (
    version !== dashboardHistoryVersion ||
    robotId !== dashboardState.robot?.id ||
    range !== dashboardState.range ||
    rate !== dashboardState.rate
  ) {
    return;
  }

  dashboardState.history = history;
  dashboardState.historyError = historyError;

  renderDashboardHistory();
}
async function refreshDashboardHistory() {
  if (isDashboardHistoryRefreshing) {
    hasPendingDashboardHistoryRefresh = true;
    return;
  }

  isDashboardHistoryRefreshing = true;

  try {
    do {
      hasPendingDashboardHistoryRefresh = false;

      await loadDashboardHistory();
    } while (hasPendingDashboardHistoryRefresh && dashboardState.robot);
  } finally {
    isDashboardHistoryRefreshing = false;
  }
}
function applyDashboardSnapshot(snapshot) {
  const robotChanged = dashboardState.robot?.id !== snapshot.robot?.id;

  if (robotChanged) {
    dashboardHistoryVersion += 1;
    dashboardState.history = null;
    dashboardState.historyError = null;
  }
  dashboardState.robot = snapshot.robot;
  dashboardState.telemetry = snapshot.telemetry;
  dashboardState.freshness = snapshot.freshness;
  dashboardState.isLoading = snapshot.isLoading;
  dashboardState.error = snapshot.error;
  window.aegironTelemetryWidgets.render(document, snapshot);
  renderDashboardHistory();
  if (snapshot.robot && snapshot.hasLoaded && !snapshot.isLoading) {
    refreshDashboardHistory().catch((error) => {
      console.error("Could not refresh dashboard history:", error);
    });
  }
}
function applyDashboardSystemStatus(snapshot) {
  dashboardState.systemStatus = snapshot.response;
  dashboardState.systemStatusError = snapshot.error;

  window.aegironSubsystemStatus.renderCards(
    document,
    dashboardState.systemStatus,
  );
}
function initializeDashboard() {
  const data = window.aegironRobotData;
  const statusData = window.aegironSystemStatusData;

  data.subscribe(applyDashboardSnapshot);
  applyDashboardSnapshot(data.getSnapshot());

  statusData.subscribe(applyDashboardSystemStatus);
  applyDashboardSystemStatus(statusData.getSnapshot());

  statusData.start();
}

initializeDashboard();

// Recheck display freshness locally; this timer sends no requests.
window.setInterval(() => {
  window.aegironTelemetryWidgets.render(document, dashboardState);

  window.aegironSubsystemStatus.renderCards(
    document,
    dashboardState.systemStatus,
  );
}, 1000);
