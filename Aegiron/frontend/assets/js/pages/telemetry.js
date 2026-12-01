const telemetryState = {
  robots: [],
  robot: null,
  latest: null,
  freshness: null,
  range: "1h",
  rate: "1",
  history: null,
  historyError: null,
  export: {
    running: false,
    cancelled: false,
    message: "",
    isError: false,
    downloadUrl: null,
    filename: "",
  },
  table: {
    page: 1,
    pageSize: 50,
    snapshot: null,
    data: null,
    error: null,
    isLoading: false,
    requestId: 0,
    isLive: true,
  },
};
let isTelemetryRefreshRunning = false;
let hasPendingTelemetryRefresh = false;
let telemetrySelectionVersion = 0;
function getFreshTelemetryValue(group, field) {
  return window.aegironReadings.getFreshReading(
    {
      telemetry: telemetryState.latest,
      freshness: telemetryState.freshness,
    },
    group,
    field,
  );
}
function renderAiCard() {
  const card = document.querySelector('[data-metric="ai-inference"]');

  if (!card) {
    return;
  }

  const load = getFreshTelemetryValue("ai", "inferenceLoadPercentage");

  card.querySelector("[data-metric-value]").textContent =
    load === null ? "—" : `${load.toFixed(1)}%`;

  card.querySelector(".telemetry-metric-caption").textContent =
    load === null ? "No current data" : "Inference load";

  card
    .querySelector(".telemetry-inference-wave-line")
    ?.setAttribute("points", "");
}
const getTelemetryHistorySeries =
  window.aegironTelemetryHistory.getTelemetryHistorySeries;
const buildTelemetryHistoryPath =
  window.aegironTelemetryHistory.buildTelemetryHistoryPath;
const renderTelemetryChartLabels =
  window.aegironTelemetryHistory.renderTelemetryChartLabels;
function renderOrientationHistory() {
  const panel = document.querySelector('[data-chart="orientation"]');

  window.aegironTelemetryHistory.renderOrientationHistory(
    panel,
    telemetryState.history,
    telemetryState.historyError,
  );
}
function renderBatteryHistory() {
  const panel = document.querySelector('[data-chart="battery"]');

  if (!panel) {
    return;
  }

  const message = panel.querySelector("[data-chart-message]");

  panel.querySelectorAll("path[data-series]").forEach((path) => {
    path.setAttribute("d", "");
  });

  panel.querySelector("[data-chart-labels]").replaceChildren();
  message.hidden = false;

  if (telemetryState.historyError) {
    message.textContent = telemetryState.historyError;
    return;
  }

  const history = telemetryState.history;

  if (!history) {
    message.textContent = "History not loaded yet.";
    return;
  }

  const start = Date.parse(history.windowStart);
  const end = Date.parse(history.windowEnd);

  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    message.textContent = "Invalid history time range.";
    return;
  }

  const series = {
    "robot-battery": getTelemetryHistorySeries(
      telemetryState.history,
      "robotBattery",
      "percentage",
    ),
    "controller-battery": getTelemetryHistorySeries(
      telemetryState.history,
      "controllerBattery",
      "percentage",
    ),
  };

  const hasReadings = Object.values(series).some((points) =>
    points.some(
      (point) =>
        Number.isFinite(point.value) &&
        Number.isFinite(point.time) &&
        point.time >= start &&
        point.time < end,
    ),
  );

  if (!hasReadings) {
    message.textContent = "No battery readings in this time range.";
    return;
  }

  for (const [name, points] of Object.entries(series)) {
    const path = panel.querySelector(`path[data-series="${name}"]`);

    path.setAttribute(
      "d",
      buildTelemetryHistoryPath(telemetryState.history, points, 0, 100),
    );
  }

  renderTelemetryChartLabels(
  panel,
  telemetryState.history,
  0,
  100,
  "%",
);

  message.textContent = "";
  message.hidden = true;
}
function renderInferenceHistory() {
  const panel = document.querySelector('[data-chart="inference"]');

  if (!panel) {
    return;
  }

  const message = panel.querySelector("[data-chart-message]");
  const path = panel.querySelector('path[data-series="inference-load"]');

  path.setAttribute("d", "");
  panel.querySelector("[data-chart-labels]").replaceChildren();
  message.hidden = false;

  if (telemetryState.historyError) {
    message.textContent = telemetryState.historyError;
    return;
  }

  const history = telemetryState.history;

  if (!history) {
    message.textContent = "History not loaded yet.";
    return;
  }

  const start = Date.parse(history.windowStart);
  const end = Date.parse(history.windowEnd);

  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    message.textContent = "Invalid history time range.";
    return;
  }

  const points = getTelemetryHistorySeries(
    telemetryState.history,
    "ai",
    "inferenceLoadPercentage",
  );

  const hasReadings = points.some(
    (point) =>
      Number.isFinite(point.value) &&
      Number.isFinite(point.time) &&
      point.time >= start &&
      point.time < end,
  );

  if (!hasReadings) {
    message.textContent = "No AI load readings in this time range.";
    return;
  }

  path.setAttribute(
    "d",
    buildTelemetryHistoryPath(telemetryState.history, points, 0, 100),
  );
  renderTelemetryChartLabels(
  panel,
  telemetryState.history,
  0,
  100,
  "%",
);

  message.textContent = "";
  message.hidden = true;
}
function renderCommunicationHistory() {
  const panel = document.querySelector('[data-chart="communication"]');

  if (!panel) {
    return;
  }

  const message = panel.querySelector("[data-chart-message]");
  const path = panel.querySelector('path[data-series="communication-quality"]');

  path.setAttribute("d", "");
  panel.querySelector("[data-chart-labels]").replaceChildren();
  message.hidden = false;

  if (telemetryState.historyError) {
    message.textContent = telemetryState.historyError;
    return;
  }

  const history = telemetryState.history;

  if (!history) {
    message.textContent = "History not loaded yet.";
    return;
  }

  const start = Date.parse(history.windowStart);
  const end = Date.parse(history.windowEnd);

  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    message.textContent = "Invalid history time range.";
    return;
  }

  const points = getTelemetryHistorySeries(
    telemetryState.history,
    "communication",
    "qualityPercentage",
  );

  const hasReadings = points.some(
    (point) =>
      Number.isFinite(point.value) &&
      Number.isFinite(point.time) &&
      point.time >= start &&
      point.time < end,
  );

  if (!hasReadings) {
    message.textContent = "No communication readings in this time range.";
    return;
  }

  path.setAttribute(
    "d",
    buildTelemetryHistoryPath(telemetryState.history, points, 0, 100),
  );
  renderTelemetryChartLabels(
  panel,
  telemetryState.history,
  0,
  100,
  "%",
);

  message.textContent = "";
  message.hidden = true;
}
function getGpsHistoryPoints() {
  const samples = telemetryState.history?.samples ?? [];

  return samples.map((sample) => {
    const latitude = sample?.gps?.latitude;
    const longitude = sample?.gps?.longitude;

    const latitudeMetadata = sample?.fieldMetadata?.gps?.latitude;
    const longitudeMetadata = sample?.fieldMetadata?.gps?.longitude;

    const time = Date.parse(latitudeMetadata?.observedAt);
    const longitudeTime = Date.parse(longitudeMetadata?.observedAt);

    if (
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      latitude < -90 ||
      latitude > 90 ||
      longitude < -180 ||
      longitude > 180 ||
      !Number.isFinite(time) ||
      !Number.isFinite(longitudeTime) ||
      time !== longitudeTime ||
      latitudeMetadata?.sampleId == null ||
      latitudeMetadata.sampleId !== longitudeMetadata?.sampleId
    ) {
      return null;
    }

    return {
      latitude,
      longitude,
      time,
    };
  });
}
function getGpsHistoryBounds(points) {
  const validPoints = points.filter((point) => point !== null);

  if (validPoints.length === 0) {
    return null;
  }

  const latitudes = validPoints.map((point) => point.latitude);
  const longitudes = validPoints.map((point) => point.longitude);

  const lowestLatitude = Math.min(...latitudes);
  const highestLatitude = Math.max(...latitudes);

  const lowestLongitude = Math.min(...longitudes);
  const highestLongitude = Math.max(...longitudes);

  const latitudePadding = Math.max(
    (highestLatitude - lowestLatitude) * 0.1,
    0.0001,
  );

  const longitudePadding = Math.max(
    (highestLongitude - lowestLongitude) * 0.1,
    0.0001,
  );

  return {
    minimumLatitude: Math.max(-90, lowestLatitude - latitudePadding),
    maximumLatitude: Math.min(90, highestLatitude + latitudePadding),
    minimumLongitude: Math.max(-180, lowestLongitude - longitudePadding),
    maximumLongitude: Math.min(180, highestLongitude + longitudePadding),
  };
}
function getGpsHistoryPosition(point, bounds) {
  const longitudeRange = bounds.maximumLongitude - bounds.minimumLongitude;

  const latitudeRange = bounds.maximumLatitude - bounds.minimumLatitude;

  const horizontalRatio =
    (point.longitude - bounds.minimumLongitude) / longitudeRange;

  const verticalRatio =
    (point.latitude - bounds.minimumLatitude) / latitudeRange;

  return {
    x: 88 + horizontalRatio * 320,
    y: 116 - verticalRatio * 104,
  };
}
function renderGpsHistoryAxes(panel, bounds) {
  const grid = panel.querySelector("[data-gps-history-grid]");
  const labels = panel.querySelector("[data-gps-history-labels]");
  const svgNamespace = "http://www.w3.org/2000/svg";

  grid.replaceChildren();
  labels.replaceChildren();

  function appendElement(container, tag, attributes, text = null) {
    const element = document.createElementNS(svgNamespace, tag);

    for (const [name, value] of Object.entries(attributes)) {
      element.setAttribute(name, String(value));
    }

    if (text !== null) {
      element.textContent = text;
    }

    container.append(element);
  }

  for (let index = 0; index <= 3; index += 1) {
    const ratio = index / 3;
    const y = 12 + ratio * 104;

    const latitude =
      bounds.maximumLatitude -
      ratio * (bounds.maximumLatitude - bounds.minimumLatitude);

    appendElement(grid, "line", {
      x1: 88,
      y1: y,
      x2: 408,
      y2: y,
    });

    appendElement(
      labels,
      "text",
      { x: 80, y: y + 3, "text-anchor": "end" },
      `${Math.abs(latitude).toFixed(5)}° ${latitude < 0 ? "S" : "N"}`,
    );
  }

  for (let index = 0; index <= 2; index += 1) {
    const ratio = index / 2;
    const x = 88 + ratio * 320;

    const longitude =
      bounds.minimumLongitude +
      ratio * (bounds.maximumLongitude - bounds.minimumLongitude);

    appendElement(grid, "line", {
      x1: x,
      y1: 12,
      x2: x,
      y2: 116,
    });

    const anchor = index === 0 ? "start" : index === 2 ? "end" : "middle";

    appendElement(
      labels,
      "text",
      { x, y: 134, "text-anchor": anchor },
      `${Math.abs(longitude).toFixed(5)}° ${longitude < 0 ? "W" : "E"}`,
    );
  }
}
function renderGpsHistory() {
  const panel = document.querySelector('[data-chart="gps-history"]');

  if (!panel) {
    return;
  }

  const message = panel.querySelector("[data-chart-message]");
  const path = panel.querySelector("[data-gps-history-path]");
  const markers = panel.querySelector("[data-gps-history-points]");
  const svgNamespace = "http://www.w3.org/2000/svg";

  path.setAttribute("d", "");
  markers.replaceChildren();
  panel.querySelector("[data-gps-history-grid]").replaceChildren();
  panel.querySelector("[data-gps-history-labels]").replaceChildren();
  message.hidden = false;

  if (telemetryState.historyError) {
    message.textContent = telemetryState.historyError;
    return;
  }

  const history = telemetryState.history;

  if (!history) {
    message.textContent = "History not loaded yet.";
    return;
  }

  const start = Date.parse(history.windowStart);
  const end = Date.parse(history.windowEnd);
  const bucketMs = history.effectiveBucketSeconds * 1000;

  if (
    ![start, end, bucketMs].every(Number.isFinite) ||
    end <= start ||
    bucketMs <= 0
  ) {
    message.textContent = "Invalid GPS history time range.";
    return;
  }

  const points = getGpsHistoryPoints().map((point) =>
    point !== null && point.time >= start && point.time < end ? point : null,
  );

  const bounds = getGpsHistoryBounds(points);

  if (bounds === null) {
    message.textContent = "No GPS readings in this time range.";
    return;
  }

  renderGpsHistoryAxes(panel, bounds);

  const commands = [];
  let previous = null;

  for (const point of points) {
    if (point === null) {
      previous = null;
      continue;
    }

    const position = getGpsHistoryPosition(point, bounds);
    const bucket = Math.floor((point.time - start) / bucketMs);

    const connected =
      previous !== null &&
      bucket === previous.bucket + 1 &&
      Math.abs(point.longitude - previous.longitude) <= 180;

    const command = connected ? "L" : "M";

    commands.push(
      `${command} ${position.x.toFixed(2)} ${position.y.toFixed(2)}`,
    );

    const circle = document.createElementNS(svgNamespace, "circle");

    circle.setAttribute("class", "telemetry-gps-history-point");
    circle.setAttribute("cx", String(position.x));
    circle.setAttribute("cy", String(position.y));
    circle.setAttribute("r", "2.5");

    const title = document.createElementNS(svgNamespace, "title");
    title.textContent =
      `${point.latitude.toFixed(6)}, ${point.longitude.toFixed(6)} — ` +
      new Date(point.time).toLocaleString("en-GB");

    circle.append(title);
    markers.append(circle);

    previous = {
      bucket,
      longitude: point.longitude,
    };
  }

  path.setAttribute("d", commands.join(" "));
  message.textContent = "";
  message.hidden = true;
}
function createTelemetryTableRow(sample) {
  const row = document.createElement("tr");
  const timestampCell = document.createElement("td");
  const timestamp = Date.parse(sample.observedAt);

  if (Number.isFinite(timestamp)) {
    const time = document.createElement("time");
    const date = new Date(timestamp);

    time.dateTime = date.toISOString();
    time.textContent = date.toLocaleString("en-GB", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    time.title = date.toISOString();

    timestampCell.append(time);
  } else {
    timestampCell.textContent = "—";
  }

  row.append(timestampCell);

  const values = [
    sample.orientation?.rollDeg,
    sample.orientation?.pitchDeg,
    sample.orientation?.yawDeg,
    sample.robotBattery?.percentage,
    sample.controllerBattery?.percentage,
    sample.communication?.qualityPercentage,
    sample.ai?.inferenceLoadPercentage,
    sample.gps?.latitude,
    sample.gps?.longitude,
    sample.gps?.altitudeM,
  ];

  for (const [index, value] of values.entries()) {
    const cell = document.createElement("td");

    cell.textContent = Number.isFinite(value)
      ? value.toLocaleString("en-US", {
          useGrouping: false,
          maximumFractionDigits: index === 7 || index === 8 ? 6 : 3,
        })
      : "—";

    row.append(cell);
  }

  return row;
}
function renderTelemetryTable() {
  const panel = document.querySelector(".telemetry-raw-panel");

  if (!panel) {
    return;
  }

  const table = telemetryState.table;
  const body = panel.querySelector("[data-telemetry-table-body]");
  const status = panel.querySelector("[data-table-status]");
  const summary = panel.querySelector("[data-table-summary]");
  const pageLabel = panel.querySelector("[data-table-page]");
  const previousButton = panel.querySelector("[data-table-previous]");
  const nextButton = panel.querySelector("[data-table-next]");
  const latestButton = panel.querySelector("[data-table-latest]");

  const data =
    table.data?.page === table.page &&
    table.data?.range === telemetryState.range
      ? table.data
      : null;

  const samples = data?.samples ?? [];

  panel.setAttribute("aria-busy", String(table.isLoading));
  body.replaceChildren();

  if (table.error) {
    status.textContent = "Load failed";
  } else if (table.isLoading) {
    status.textContent = "Loading...";
  } else if (data === null) {
    status.textContent = "Not loaded";
  } else {
    status.textContent = table.isLive ? "Live updates" : "Browsing snapshot";
  }

  if (samples.length > 0) {
    for (const sample of samples) {
      body.append(createTelemetryTableRow(sample));
    }
  } else {
    const row = document.createElement("tr");
    const cell = document.createElement("td");

    cell.colSpan = 11;

    if (table.error) {
      cell.textContent = table.error;
    } else if (table.isLoading) {
      cell.textContent = "Loading telemetry records...";
    } else if (data === null) {
      cell.textContent = "Telemetry records have not been loaded yet.";
    } else {
      cell.textContent = "No telemetry records on this page.";
    }

    row.append(cell);
    body.append(row);
  }

  if (data !== null) {
    const first =
      samples.length === 0 ? 0 : (data.page - 1) * data.pageSize + 1;

    const last = samples.length === 0 ? 0 : first + samples.length - 1;

    summary.textContent = `Showing ${first}–${last} of ${data.totalCount} records`;

    pageLabel.textContent =
      data.totalPages === 0
        ? "Page —"
        : `Page ${data.page} of ${data.totalPages}`;
  } else {
    summary.textContent = "Records not loaded";
    pageLabel.textContent = "Page —";
  }

  previousButton.disabled =
    table.isLoading ||
    data === null ||
    table.snapshot === null ||
    table.page <= 1;

  nextButton.disabled =
    table.isLoading ||
    data === null ||
    table.snapshot === null ||
    table.page >= data.totalPages;

  latestButton.disabled = table.isLoading || telemetryState.robot === null;
}
function escapeCsvValue(value) {
  if (value === null || value === undefined) {
    return "";
  }

  const text = String(value);

  return `"${text.replaceAll('"', '""')}"`;
}
function buildTelemetryCsv(samples, includeHeader = true) {
  const headers = [
    "sample_id",
    "observed_at_utc",
    "received_at_utc",
    "roll_deg",
    "pitch_deg",
    "yaw_deg",
    "robot_battery_percentage",
    "robot_battery_voltage_v",
    "controller_battery_percentage",
    "controller_battery_voltage_v",
    "communication_quality_percentage",
    "ai_inference_load_percentage",
    "latitude",
    "longitude",
    "altitude_m",
    "satellite_count",
    "distance_front_cm",
    "distance_left_cm",
    "distance_right_cm",
    "distance_rear_cm",
  ];
  const rows = samples.map((sample) => [
    sample.id,
    sample.observedAt,
    sample.receivedAt,
    sample.orientation?.rollDeg,
    sample.orientation?.pitchDeg,
    sample.orientation?.yawDeg,
    sample.robotBattery?.percentage,
    sample.robotBattery?.voltageV,
    sample.controllerBattery?.percentage,
    sample.controllerBattery?.voltageV,
    sample.communication?.qualityPercentage,
    sample.ai?.inferenceLoadPercentage,
    sample.gps?.latitude,
    sample.gps?.longitude,
    sample.gps?.altitudeM,
    sample.gps?.satelliteCount,
    sample.distanceSensors?.frontCm,
    sample.distanceSensors?.leftCm,
    sample.distanceSensors?.rightCm,
    sample.distanceSensors?.rearCm,
  ]);
  return (includeHeader ? [headers, ...rows] : rows)
    .map((row) => row.map(escapeCsvValue).join(","))
    .join("\r\n");
}
function renderTelemetryExport() {
  const state = telemetryState.export;
  const button = document.querySelector("[data-telemetry-export]");
  if (!button) return;
  button.disabled = state.running || telemetryState.robot === null;
  const cancel = document.querySelector("[data-telemetry-export-cancel]");
  cancel.hidden = !state.running;
  cancel.disabled = state.cancelled;
  const message = document.querySelector("[data-telemetry-export-status]");
  message.textContent = state.message;
  message.dataset.state = state.isError ? "error" : "info";
  const download = document.querySelector("[data-telemetry-export-download]");
  if (download) download.hidden = state.running || state.downloadUrl === null;
  document
    .querySelectorAll("[data-telemetry-time-range], [data-chart-range]")
    .forEach((select) => {
      select.disabled = state.running;
    });
  const source = document.querySelector("[data-telemetry-source]");
  if (source)
    source.disabled = state.running || telemetryState.robots.length < 2;
}
function cancelTelemetryExport() {
  if (!telemetryState.export.running) return;
  telemetryState.export.cancelled = true;
  telemetryState.export.message = "Cancelling export...";
  renderTelemetryExport();
}
function downloadTelemetryCsv(parts, filename) {
  const blob = new Blob(["\uFEFF", ...parts], {
    type: "text/csv;charset=utf-8",
  });
  const state = telemetryState.export;
  if (state.downloadUrl) URL.revokeObjectURL(state.downloadUrl);
  state.downloadUrl = URL.createObjectURL(blob);
  state.filename = filename;
  const link = document.querySelector("[data-telemetry-export-download]");
  link.href = state.downloadUrl;
  link.download = filename;
  // The visible link also supports browsers that defer an automatic download.
  link.click();
}
async function exportTelemetryData() {
  const state = telemetryState.export;
  const robot = telemetryState.robot;
  if (state.running || robot === null) return;
  const range = telemetryState.range;
  if (state.downloadUrl) URL.revokeObjectURL(state.downloadUrl);
  state.downloadUrl = null;
  state.filename = "";
  state.running = true;
  state.cancelled = false;
  state.isError = false;
  state.message = "Preparing export...";
  renderTelemetryExport();
  try {
    const parts = [];
    const seenIds = new Set();
    let snapshot = null;
    let firstPage = null;
    let totalBytes = 0;
    let page = 1;
    do {
      const data = await window.aegironRobotApi.getRobotTelemetrySamples(
        robot.id,
        range,
        page,
        100,
        snapshot,
      );
      if (
        state.cancelled ||
        telemetryState.robot?.id !== robot.id ||
        telemetryState.range !== range
      ) {
        state.cancelled = true;
        throw new Error("Export cancelled.");
      }
      if (data === null) throw new Error("Sign in again to export telemetry.");
      firstPage ??= data;
      snapshot ??= data.snapshot;
      const expectedRows = Math.min(
        100,
        Math.max(0, firstPage.totalCount - (page - 1) * 100),
      );
      if (
        data.page !== page ||
        data.pageSize !== 100 ||
        data.range !== range ||
        data.snapshot !== snapshot ||
        data.totalCount !== firstPage.totalCount ||
        data.totalPages !== Math.ceil(firstPage.totalCount / 100) ||
        data.windowStart !== firstPage.windowStart ||
        data.windowEnd !== firstPage.windowEnd ||
        data.samples.length !== expectedRows
      )
        throw new Error(
          "Telemetry records changed or the response was incomplete. Please retry export.",
        );
      for (const sample of data.samples) {
        if (!Number.isSafeInteger(sample.id) || seenIds.has(sample.id)) {
          throw new Error(
            "The export contains invalid or duplicate records. Please retry.",
          );
        }
        seenIds.add(sample.id);
      }
      const csv = buildTelemetryCsv(data.samples, page === 1) + "\r\n";
      totalBytes += new TextEncoder().encode(csv).byteLength;
      if (totalBytes > 64 * 1024 * 1024) {
        throw new Error(
          "This export exceeds 64 MB. Select a shorter time range.",
        );
      }
      parts.push(csv);
      state.message = `Preparing ${robot.code} (${range}): ${seenIds.size} of ${firstPage.totalCount} records`;
      renderTelemetryExport();
      page += 1;
    } while (page <= firstPage.totalPages);
    if (seenIds.size === 0) {
      state.message = "No telemetry records in the selected time range.";
      return;
    }
    const code = String(robot.code || robot.id).replace(/[^a-zA-Z0-9_-]/g, "_");
    const timestamp = firstPage.windowEnd.replace(/[:.]/g, "-");
    downloadTelemetryCsv(parts, `${code}-telemetry-${range}-${timestamp}.csv`);
    state.message = `CSV ready: ${seenIds.size} records for ${robot.code} (${range}). Times are UTC. Use Download CSV if needed.`;
  } catch (error) {
    state.isError = !state.cancelled;
    state.message = state.cancelled
      ? "Export cancelled. No file was downloaded."
      : `Export failed: ${error.message || "Please try again."}`;
  } finally {
    state.running = false;
    renderTelemetryExport();
  }
}
function renderTelemetryRobotSelector() {
  const select = document.querySelector("[data-telemetry-source]");
  if (!select) return;
  const choices = telemetryState.robots.map((robot) => [
    robot.id,
    robot.code || robot.name || robot.id,
  ]);
  const key = JSON.stringify(choices);
  if (select.dataset.choices !== key) {
    select.replaceChildren();
    for (const [id, name] of choices) {
      const option = document.createElement("option");
      option.value = id;
      option.textContent = name;
      select.append(option);
    }
    if (choices.length === 0) {
      const option = document.createElement("option");
      option.value = "";
      option.textContent = "No robot available";
      select.append(option);
    }
    select.dataset.choices = key;
  }
  select.value = telemetryState.robot?.id ?? "";
  select.disabled = telemetryState.export.running || choices.length < 2;
}
function handleTelemetryRobotChange(event) {
  if (telemetryState.export.running) return;
  window.aegironRobotData.selectRobot(event.target.value);
}
function renderTelemetryLiveMetrics() {
  window.aegironTelemetryWidgets.render(document, {
    telemetry: telemetryState.latest,
    freshness: telemetryState.freshness,
  });
  renderAiCard();
}
function renderTelemetryMetrics() {
  renderTelemetryLiveMetrics();
  renderOrientationHistory();
  renderBatteryHistory();
  renderInferenceHistory();
  renderCommunicationHistory();
  renderGpsHistory();
  renderTelemetryTable();
  renderTelemetryRobotSelector();
  renderTelemetryExport();
}
function applyTelemetrySnapshot(snapshot) {
  const changedRobot = telemetryState.robot?.id !== snapshot.robot?.id;
  if (changedRobot || !snapshot.robot) {
    telemetrySelectionVersion += 1;
    telemetryState.history = null;
    telemetryState.historyError = null;
    resetTelemetryTable();
  }
  telemetryState.robots = snapshot.robots;
  telemetryState.robot = snapshot.robot;
  telemetryState.latest = snapshot.telemetry;
  telemetryState.freshness = snapshot.freshness;
  if (!snapshot.robot && snapshot.hasLoaded) {
    telemetryState.table.error = snapshot.error
      ? "Could not load the robot list."
      : "No robot is available.";
  }
  renderTelemetryMetrics();
}

function receiveTelemetrySnapshot(snapshot) {
  applyTelemetrySnapshot(snapshot);
  // Loading notifications update current cards, but never start extra history requests.
  if (snapshot.robot && snapshot.hasLoaded && !snapshot.isLoading) {
    void refreshTelemetry(true);
    void runDeviceTrustCheck(snapshot.robot.id);
  }
}

let deviceTrustCheckStarted = false;

function connectTelemetryData() {
  const data = window.aegironRobotData;
  data.subscribe(receiveTelemetrySnapshot);
  receiveTelemetrySnapshot(data.getSnapshot());
  data.start();
}

function setTrustLine(selector, text, className) {
  const line = document.querySelector(selector);
  if (!line) {
    return;
  }
  line.textContent = text;
  line.classList.remove("is-blocked", "is-allowed");
  if (className) {
    line.classList.add(className);
  }
}

async function postTelemetrySample(robotId, source, messageId) {
  const host = window.location.hostname || "127.0.0.1";
  const response = await fetch(
    `http://${host}:3000/api/robots/${encodeURIComponent(robotId)}/telemetry/samples`,
    {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        source,
        messageId,
        observedAt: new Date().toISOString(),
        data:
          source === "esp32"
            ? { robotBattery: { percentage: 9 } }
            : { gps: { latitude: 31.95, longitude: 35.91 } },
      }),
    },
  );
  const payload = await response.json().catch(() => ({}));
  return { status: response.status, payload };
}

async function runDeviceTrustCheck(robotId) {
  const panel = document.querySelector("[data-device-trust]");
  if (!panel || deviceTrustCheckStarted) {
    return;
  }
  deviceTrustCheckStarted = true;
  panel.hidden = false;
  setTrustLine(
    "[data-trust-spoof]",
    "Sending fake ESP32 battery (9%) from this browser session…",
  );
  setTrustLine("[data-trust-operator]", "Then writing slam-laptop GPS as operator…");

  try {
    const spoof = await postTelemetrySample(
      robotId,
      "esp32",
      `ui-spoof-${Date.now()}`,
    );
    const spoofCode = spoof.payload?.error?.code || "";
    const spoofBlocked =
      spoof.status === 403 && spoofCode === "DEVICE_AUTH_REQUIRED";
    setTrustLine(
      "[data-trust-spoof]",
      spoofBlocked
        ? `Blocked ${spoof.status} DEVICE_AUTH_REQUIRED — this login cannot pretend to be the robot.`
        : `Unexpected result ${spoof.status} ${spoofCode || spoof.payload?.error?.message || ""}`.trim(),
      spoofBlocked ? "is-blocked" : "",
    );

    const operator = await postTelemetrySample(
      robotId,
      "slam-laptop",
      `ui-op-${Date.now()}`,
    );
    const operatorOk = operator.status === 201 || operator.status === 200;
    setTrustLine(
      "[data-trust-operator]",
      operatorOk
        ? `Allowed ${operator.status} — operator sources (slam-laptop / ai-worker) still work.`
        : `Operator write failed ${operator.status} ${operator.payload?.error?.message || ""}`.trim(),
      operatorOk ? "is-allowed" : "is-blocked",
    );
  } catch (error) {
    setTrustLine(
      "[data-trust-spoof]",
      `Check failed: ${error.message || "network error"}`,
      "is-blocked",
    );
  }
}
async function loadTelemetryHistory(robotId) {
  const range = telemetryState.range;
  const rate = telemetryState.rate;
  const selectionVersion = telemetrySelectionVersion;

  telemetryState.history = null;
  telemetryState.historyError = null;

  try {
    const response = await window.aegironRobotApi.getRobotTelemetryHistory(
      robotId,
      range,
      rate,
    );

    if (
      selectionVersion !== telemetrySelectionVersion ||
      range !== telemetryState.range ||
      rate !== telemetryState.rate ||
      robotId !== telemetryState.robot?.id
    ) {
      return null;
    }

    telemetryState.history = response;
    return response;
  } catch (error) {
    if (
      selectionVersion !== telemetrySelectionVersion ||
      range !== telemetryState.range ||
      rate !== telemetryState.rate ||
      robotId !== telemetryState.robot?.id
    ) {
      return null;
    }

    telemetryState.historyError = "Could not load telemetry history.";
    console.error("Could not load telemetry history:", error);

    return null;
  }
}
function resetTelemetryTable() {
  const table = telemetryState.table;

  table.requestId += 1;
  table.page = 1;
  table.snapshot = null;
  table.data = null;
  table.error = null;
  table.isLoading = false;
  table.isLive = true;
}
async function loadTelemetryTable(robotId) {
  const table = telemetryState.table;
  const range = telemetryState.range;
  const page = table.page;
  const snapshot = table.isLive ? null : table.snapshot;
  const requestId = ++table.requestId;

  table.isLoading = true;
  table.error = null;
  renderTelemetryTable();
  const isCurrentRequest = () =>
    requestId === table.requestId &&
    range === telemetryState.range &&
    page === table.page &&
    robotId === telemetryState.robot?.id;

  try {
    const response = await window.aegironRobotApi.getRobotTelemetrySamples(
      robotId,
      range,
      page,
      table.pageSize,
      snapshot,
    );

    if (!isCurrentRequest()) {
      return null;
    }

    table.data = response;
    table.snapshot = response?.snapshot ?? null;

    return response;
  } catch (error) {
    if (!isCurrentRequest()) {
      return null;
    }

    table.data = null;
    table.error = "Could not load telemetry records.";

    console.error("Could not load telemetry records:", error);

    return null;
  } finally {
    if (requestId === table.requestId) {
      table.isLoading = false;
      renderTelemetryTable();
    }
  }
}
async function initializeTelemetry() {
  const robot = telemetryState.robot;
  if (!robot) return;
  const table = telemetryState.table;
  const shouldLoadTable =
    !table.isLoading && (table.isLive || table.data === null);
  await Promise.allSettled([
    loadTelemetryHistory(robot.id),
    shouldLoadTable ? loadTelemetryTable(robot.id) : Promise.resolve(null),
  ]);
  renderTelemetryMetrics();
}
async function refreshTelemetry(queueIfBusy = false) {
  if (isTelemetryRefreshRunning) {
    if (queueIfBusy) {
      hasPendingTelemetryRefresh = true;
    }

    return;
  }

  isTelemetryRefreshRunning = true;

  try {
    do {
      hasPendingTelemetryRefresh = false;
      await initializeTelemetry();
    } while (hasPendingTelemetryRefresh);
  } finally {
    isTelemetryRefreshRunning = false;
  }
}
function handleTelemetryRateChange(event) {
  const rate = event.target.value;

  if (!["1", "5", "10"].includes(rate)) {
    return;
  }

  if (rate === telemetryState.rate) {
    return;
  }

  telemetryState.rate = rate;
  telemetrySelectionVersion += 1;
  telemetryState.history = null;
  telemetryState.historyError = null;

  renderOrientationHistory();
  renderBatteryHistory();
  renderInferenceHistory();
  renderCommunicationHistory();
  renderGpsHistory();
  void refreshTelemetry(true);
}
function handleTelemetryRangeChange(event) {
  if (telemetryState.export.running) return;
  const range = event.target.value;

  if (!["1h", "6h", "24h"].includes(range)) {
    return;
  }

  if (range === telemetryState.range) {
    return;
  }

  telemetryState.range = range;
  telemetrySelectionVersion += 1;
  telemetryState.history = null;
  telemetryState.historyError = null;
  resetTelemetryTable();

  document
    .querySelectorAll("[data-telemetry-time-range], [data-chart-range]")
    .forEach((select) => {
      select.value = range;
    });

  renderOrientationHistory();
  renderBatteryHistory();
  renderInferenceHistory();
  renderCommunicationHistory();
  renderGpsHistory();
  renderTelemetryTable();
  void refreshTelemetry(true);
}
document
  .querySelectorAll("[data-telemetry-time-range], [data-chart-range]")
  .forEach((select) => {
    select.addEventListener("change", handleTelemetryRangeChange);
  });
document
  .querySelector("[data-telemetry-data-rate]")
  ?.addEventListener("change", handleTelemetryRateChange);
document
  .querySelector("[data-table-previous]")
  ?.addEventListener("click", () => {
    changeTelemetryTablePage(-1);
  });

document.querySelector("[data-table-next]")?.addEventListener("click", () => {
  changeTelemetryTablePage(1);
});

document
  .querySelector("[data-table-latest]")
  ?.addEventListener("click", returnToLatestTelemetry);
document
  .querySelector("[data-telemetry-export]")
  ?.addEventListener("click", exportTelemetryData);
document
  .querySelector("[data-telemetry-export-cancel]")
  ?.addEventListener("click", cancelTelemetryExport);
document
  .querySelector("[data-telemetry-source]")
  ?.addEventListener("change", handleTelemetryRobotChange);

connectTelemetryData();
// Display-only expiry; current readings and history refresh from manager notifications.
window.setInterval(renderTelemetryLiveMetrics, 1000);
function changeTelemetryTablePage(direction) {
  const table = telemetryState.table;
  const robot = telemetryState.robot;

  if (
    !robot ||
    table.isLoading ||
    table.data === null ||
    table.snapshot === null
  ) {
    return;
  }

  const nextPage = table.page + direction;

  if (
    !Number.isInteger(nextPage) ||
    nextPage < 1 ||
    nextPage > table.data.totalPages
  ) {
    return;
  }

  table.page = nextPage;
  table.isLive = false;
  table.data = null;

  void loadTelemetryTable(robot.id);
}
function returnToLatestTelemetry() {
  const robot = telemetryState.robot;

  if (!robot || telemetryState.table.isLoading) {
    return;
  }

  resetTelemetryTable();
  void loadTelemetryTable(robot.id);
}
