const subsystemIconByCode = Object.freeze({
  "robot-controller": "assets/icons/dashboard/controller.svg",
  "controller-link": "assets/icons/dashboard/wifi.svg",
  "esp32-cam": "assets/icons/dashboard/camera.svg",
  "ultrasonic-sensors": "assets/icons/dashboard/obstacle.svg",
  "ai-worker": "assets/icons/dashboard/ai-worker.svg",
  "backend-server": "assets/icons/dashboard/system-summary.svg",
  database: "assets/icons/dashboard/storage.svg",
  storage: "assets/icons/dashboard/storage.svg",
  "gps-sensor": "assets/icons/dashboard/location.svg",
  "network-health": "assets/icons/dashboard/signal.svg",
});
const defaultSubsystemIcon = "assets/icons/dashboard/system-summary.svg";
const eventSymbolByType = Object.freeze({
  recovery: "✓",
  degraded: "!",
  offline: "×",
  "no-data": "?",
});
const systemStatusData = {
  robot: null,
  subsystems: [],
  events: [],
  heartbeatUpdatedAt: null,
  liveStatusUnavailable: false,
  metrics: {
    averageLatency: "—",
    uptime: "—",
  },
};
const HEARTBEAT_REFRESH_INTERVAL_MS = 10_000;

let systemStatusRobotVersion = 0;
let heartbeatUnavailable = false;
let systemStatusRequestFailed = false;
let latestSystemStatusResponse = null;
let latestHeartbeatResponse = null;
let lastHeartbeatRequestAt = null;
let isHeartbeatRefreshRunning = false;
let pendingHeartbeatRefresh = false;
const systemStatusFeedback = document.querySelector(
  "[data-system-status-feedback]",
);

function setSystemStatusFeedback(state, message = "") {
  if (!systemStatusFeedback) {
    return;
  }

  if (state === null) {
    systemStatusFeedback.hidden = true;
    systemStatusFeedback.textContent = "";
    systemStatusFeedback.removeAttribute("data-state");
    return;
  }

  systemStatusFeedback.hidden = false;
  systemStatusFeedback.dataset.state = state;
  systemStatusFeedback.textContent = message;
}
const htmlCharacterEscapes = Object.freeze({
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#039;",
});

function escapeHtml(value) {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (character) => htmlCharacterEscapes[character],
  );
}
function formatDuration(totalSeconds) {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) {
    return "—";
  }

  const wholeSeconds = Math.floor(totalSeconds);
  const hours = Math.floor(wholeSeconds / 3600);
  const minutes = Math.floor((wholeSeconds % 3600) / 60);
  const seconds = wholeSeconds % 60;

  const parts = [];

  if (hours > 0) {
    parts.push(`${hours}h`);
  }

  if (minutes > 0 || hours > 0) {
    parts.push(`${minutes}m`);
  }

  parts.push(`${seconds}s`);

  return parts.join(" ");
}
function formatRelativeTime(timestamp, referenceTimestamp) {
  if (!timestamp) {
    return "—";
  }

  const timestampMs = new Date(timestamp).getTime();

  const referenceMs = referenceTimestamp
    ? new Date(referenceTimestamp).getTime()
    : Date.now();

  if (!Number.isFinite(timestampMs) || !Number.isFinite(referenceMs)) {
    return "—";
  }

  const elapsedSeconds = Math.max(
    0,
    Math.floor((referenceMs - timestampMs) / 1000),
  );

  if (elapsedSeconds < 60) {
    return `${elapsedSeconds}s ago`;
  }

  const elapsedMinutes = Math.floor(elapsedSeconds / 60);

  if (elapsedMinutes < 60) {
    return `${elapsedMinutes}m ago`;
  }

  const elapsedHours = Math.floor(elapsedMinutes / 60);

  if (elapsedHours < 24) {
    return `${elapsedHours}h ago`;
  }

  const elapsedDays = Math.floor(elapsedHours / 24);

  return `${elapsedDays}d ago`;
}
const ultrasonicDirectionByField = Object.freeze({
  frontCm: "Front",
  leftCm: "Left",
  rightCm: "Right",
  rearCm: "Rear",
});

function findNearestFreshUltrasonicReading(telemetry, freshness) {
  let nearestReading = null;

  for (const [field, direction] of Object.entries(ultrasonicDirectionByField)) {
    const value = window.aegironReadings.getFreshReading(
      { telemetry, freshness },
      "distanceSensors",
      field,
    );

    if (value === null || value < 0) {
      continue;
    }

    if (nearestReading === null || value < nearestReading.valueCm) {
      nearestReading = {
        direction,
        valueCm: value,
      };
    }
  }

  return nearestReading;
}
function getSubsystemDetail(subsystem, telemetry, freshness) {
  if (subsystem.code === "ultrasonic-sensors") {
    const nearestReading = findNearestFreshUltrasonicReading(
      telemetry,
      freshness,
    );

    return {
      label: "Nearest",
      value:
        nearestReading === null
          ? "—"
          : `${nearestReading.valueCm} cm (${nearestReading.direction})`,
    };
  }

  if (
    subsystem.isStale === true ||
    normalizeHealthState(subsystem.status) === "no-data"
  ) {
    return {
      label: Number.isFinite(subsystem.latencyMs) ? "Latency" : "Uptime",
      value: "—",
    };
  }

  if (Number.isFinite(subsystem.latencyMs)) {
    return {
      label: "Latency",
      value: `${subsystem.latencyMs} ms`,
    };
  }

  if (Number.isFinite(subsystem.uptimeSeconds)) {
    return {
      label: "Uptime",
      value: formatDuration(subsystem.uptimeSeconds),
    };
  }

  return {
    label: "Uptime",
    value: "—",
  };
}
function buildLastFaultBySubsystemCode(events) {
  const lastFaultByCode = new Map();

  if (!Array.isArray(events)) {
    return lastFaultByCode;
  }

  for (const event of events) {
    const subsystemCode = event?.subsystem?.code;

    if (
      !subsystemCode ||
      event.type === "recovery" ||
      lastFaultByCode.has(subsystemCode)
    ) {
      continue;
    }

    lastFaultByCode.set(subsystemCode, event.title);
  }

  return lastFaultByCode;
}
function mapEventForDisplay(event) {
  const occurredAt = new Date(event.occurredAt);

  const hasValidTimestamp = Number.isFinite(occurredAt.getTime());

  const state = Object.hasOwn(eventSymbolByType, event.type)
    ? event.type
    : "no-data";

  return {
    id: escapeHtml(event.id),
    state,
    label: state.replace("-", " ").toUpperCase(),
    symbol: eventSymbolByType[state],
    timestamp: hasValidTimestamp ? occurredAt.toISOString() : "",
    time: hasValidTimestamp
      ? occurredAt.toLocaleTimeString("en-GB", {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hour12: false,
        })
      : "—",
    date: hasValidTimestamp
      ? occurredAt.toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
        })
      : "—",
    title: escapeHtml(event.title),
    description: escapeHtml(event.description),
  };
}
const healthSummaryContainer = document.querySelector("[data-health-summary]");

const normalizeHealthState = window.aegironReadings.normalizeHealthState;

function getHealthCounts(subsystems) {
  const counts = {
    total: subsystems.length,
    online: 0,
    degraded: 0,
    offline: 0,
    "no-data": 0,
  };

  for (const subsystem of subsystems) {
    counts[normalizeHealthState(subsystem.status)] += 1;
  }

  return counts;
}
function mapSubsystemForDisplay(
  subsystem,
  evaluatedAt,
  lastFaultByCode,
  telemetry,
  freshness,
) {
  const detail = getSubsystemDetail(subsystem, telemetry, freshness);
  const status = normalizeHealthState(subsystem.status);
  const lastFault = lastFaultByCode.get(subsystem.code);

  return {
    id: escapeHtml(subsystem.id),
    code: subsystem.code,
    name: escapeHtml(subsystem.name),
    description: escapeHtml(subsystem.description),
    status,
    icon: subsystemIconByCode[subsystem.code] ?? defaultSubsystemIcon,
    heartbeat: formatRelativeTime(subsystem.lastHeartbeatAt, evaluatedAt),
    detailLabel: detail.label,
    detailValue: detail.value,
    lastFault: escapeHtml(
      lastFault ??
        (["degraded", "offline"].includes(status)
          ? "Details unavailable"
          : "—"),
    ),
    heartbeatStates: [],
  };
}
function buildSystemMetrics(subsystems) {
  const safeSubsystems = Array.isArray(subsystems) ? subsystems : [];

  const currentSubsystems = safeSubsystems.filter(
    (subsystem) => normalizeHealthState(subsystem.status) !== "no-data",
  );

  const latencyValues = currentSubsystems
    .map((subsystem) => subsystem.latencyMs)
    .filter(Number.isFinite);

  const averageLatency =
    latencyValues.length > 0
      ? Math.round(
          latencyValues.reduce((total, latency) => total + latency, 0) /
            latencyValues.length,
        )
      : null;

  const backendSubsystem = currentSubsystems.find(
    (subsystem) => subsystem.code === "backend-server",
  );

  return {
    averageLatency: averageLatency === null ? "—" : `${averageLatency} ms`,
    uptime: formatDuration(backendSubsystem?.uptimeSeconds),
  };
}
function applySystemStatusResponse(response, telemetryResponse = null) {
  latestSystemStatusResponse = response ?? null;
  const now = Date.now();

  const subsystems = Array.isArray(response?.subsystems)
    ? response.subsystems.map((subsystem) => {
        return {
          ...subsystem,
          status: window.aegironReadings.getFreshHealthState(
            subsystem,
            response.freshness,
            now,
          ),
        };
      })
    : [];

  const events = Array.isArray(response?.events) ? response.events : [];

  const evaluatedAt = new Date(now).toISOString();
  const telemetry = telemetryResponse?.telemetry ?? null;
  const freshness = telemetryResponse?.freshness ?? null;
  const lastFaultByCode = buildLastFaultBySubsystemCode(events);

  systemStatusData.liveStatusUnavailable = false;
  systemStatusData.robot = response?.robot ?? null;

  systemStatusData.subsystems = subsystems.map((subsystem) =>
    mapSubsystemForDisplay(
      subsystem,
      evaluatedAt,
      lastFaultByCode,
      telemetry,
      freshness,
    ),
  );

  systemStatusData.events = events.map((event) => mapEventForDisplay(event));

  systemStatusData.metrics = buildSystemMetrics(subsystems);
  applyHeartbeatHistory(latestHeartbeatResponse);

  return systemStatusData;
}
function applyHeartbeatHistory(response) {
  latestHeartbeatResponse = response ?? null;
  const heartbeatRows = Array.isArray(response?.subsystems)
    ? response.subsystems
    : [];

  const heartbeatByCode = new Map();

  for (const row of heartbeatRows) {
    if (typeof row?.code !== "string") {
      continue;
    }

    heartbeatByCode.set(row.code, row.states);
  }

  systemStatusData.subsystems = systemStatusData.subsystems.map((subsystem) => {
    const states = heartbeatByCode.get(subsystem.code);

    return {
      ...subsystem,
      heartbeatStates: Array.isArray(states) ? states : [],
    };
  });
  const timeLabels = buildHeartbeatTimeLabels(response);

  heartbeatTimeLabels.splice(0, heartbeatTimeLabels.length, ...timeLabels);
  systemStatusData.heartbeatUpdatedAt = response?.windowEnd ?? null;
  return systemStatusData;
}
function buildHeartbeatTimeLabels(response) {
  const windowStartMs = new Date(response?.windowStart).getTime();

  const windowEndMs = new Date(response?.windowEnd).getTime();

  const labelCount = 7;

  if (
    !Number.isFinite(windowStartMs) ||
    !Number.isFinite(windowEndMs) ||
    windowEndMs <= windowStartMs
  ) {
    return Array(labelCount).fill("—");
  }

  const intervalMs = (windowEndMs - windowStartMs) / (labelCount - 1);

  return Array.from({ length: labelCount }, (_, index) => {
    const labelTime = new Date(windowStartMs + intervalMs * index);

    return labelTime.toLocaleTimeString("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  });
}
function getPercentage(count, total) {
  if (total === 0) {
    return 0;
  }

  return Math.round((count / total) * 100);
}

// The card, ring, and note must use the same policy. Missing data is
// uncertainty, while an explicitly reported fault still takes priority.
function getOverallHealth(counts) {
  const missingDataNote =
    counts["no-data"] > 0 ? ` ${counts["no-data"]} with no current data.` : "";

  if (counts.offline > 0) {
    return {
      value: "Critical",
      state: "offline",
      description: `${counts.offline} offline. Attention required.${missingDataNote}`,
    };
  }

  if (counts.degraded > 0) {
    return {
      value: "Degraded",
      state: "degraded",
      description: `${counts.degraded} reporting degraded health.${missingDataNote}`,
    };
  }

  if (counts.total === 0 || counts["no-data"] > 0) {
    return {
      value: "Unknown",
      state: "no-data",
      description:
        counts.total === 0 || counts["no-data"] === counts.total
          ? "No current subsystem data"
          : `${counts["no-data"]} of ${counts.total} with no current data`,
    };
  }

  return {
    value: "Excellent",
    state: "online",
    description: "All subsystems reporting online",
  };
}

function renderHealthSummary() {
  if (!healthSummaryContainer) {
    return;
  }

  const counts = getHealthCounts(systemStatusData.subsystems);
  const totalCount = counts.total;
  const onlineCount = counts.online;
  const degradedCount = counts.degraded;
  const offlineCount = counts.offline;
  const overallHealth = getOverallHealth(counts);

  const summaryCards = [
    {
      key: "total",
      title: "Total Subsystems",
      value: totalCount,
      description: `${counts["no-data"]} with no current data`,
      state: "info",
    },
    {
      key: "online",
      title: "Online",
      value: onlineCount,
      description: `${getPercentage(onlineCount, totalCount)}% of subsystems`,
      state: "online",
    },
    {
      key: "degraded",
      title: "Degraded",
      value: degradedCount,
      description: `${getPercentage(degradedCount, totalCount)}% of subsystems`,
      state: "degraded",
    },
    {
      key: "offline",
      title: "Offline",
      value: offlineCount,
      description: `${getPercentage(offlineCount, totalCount)}% of subsystems`,
      state: "offline",
    },
    {
      key: "healthy",
      title: "Overall Health",
      value: overallHealth.value,
      description: overallHealth.description,
      state: overallHealth.state,
    },
  ];

  healthSummaryContainer.innerHTML = summaryCards
    .map(
      (card) => `
          <article
            class="
              status-card
              system-health-summary-card
            "
            data-health-state="${card.state}"
            data-summary-key="${card.key}"
            aria-label="${card.title}: ${card.value}"
          >
            <div
              class="
                status-card-icon-wrapper
                system-health-summary-icon
              "
              aria-hidden="true"
            ></div>

            <div class="status-card-content">
              <h2 class="status-card-title">
                ${card.title}
              </h2>

              <p
                class="
                  status-card-state
                  health-state-text
                "
              >
                ${card.value}
              </p>

              <p class="status-card-description">
                ${card.description}
              </p>
            </div>
          </article>
        `,
    )
    .join("");
}

const subsystemList = document.querySelector("[data-subsystem-list]");

const healthStateLabels = {
  online: "Online",
  degraded: "Degraded",
  offline: "Offline",
  "no-data": "No Data",
};

function renderSubsystemHealth() {
  if (!subsystemList) {
    return;
  }

  subsystemList.innerHTML = systemStatusData.subsystems
    .map(
      (subsystem) => `
          <article
  class="subsystem-health-card"
  data-health-state="${normalizeHealthState(subsystem.status)}"
  data-subsystem-id="${subsystem.id}"
  data-subsystem-code="${escapeHtml(subsystem.code)}"
>
            <div
              class="subsystem-health-icon-wrapper"
              aria-hidden="true"
            >
              <img
                class="subsystem-health-icon"
                src="${subsystem.icon}"
                alt=""
              />
            </div>

            <div class="subsystem-health-identity">
              <h3 class="subsystem-health-name">
                ${subsystem.name}
              </h3>

              <p class="subsystem-health-description">
                ${subsystem.description}
              </p>
            </div>

            <span
              class="
                health-state-badge
                subsystem-health-badge
              "
            >
              ${healthStateLabels[normalizeHealthState(subsystem.status)]}
            </span>

            <dl class="subsystem-health-metrics">
              <div class="subsystem-health-metric">
                <dt>Heartbeat</dt>

                <dd>${subsystem.heartbeat}</dd>
              </div>

              <div class="subsystem-health-metric">
                <dt>${subsystem.detailLabel}</dt>

                <dd>${subsystem.detailValue}</dd>
              </div>

              <div class="subsystem-health-metric">
                <dt>Last Fault</dt>

                <dd>${subsystem.lastFault}</dd>
              </div>
            </dl>
          </article>
        `,
    )
    .join("");
}

const recentEventsList = document.querySelector("[data-events-list]");

function renderRecentEvents() {
  if (!recentEventsList) {
    return;
  }

  if (systemStatusData.events.length === 0) {
    recentEventsList.innerHTML = `
      <li class="recent-events-empty">
        No recent faults or events.
      </li>
    `;
    return;
  }

  recentEventsList.innerHTML = systemStatusData.events
    .map(
      (event) => `
          <li
            class="recent-event-item"
            data-event-id="${event.id}"
            data-health-state="${event.state}"
          >
            <div class="recent-event-time">
              <time datetime="${event.timestamp}">
                ${event.time}
              </time>

              <span>${event.date}</span>
            </div>

            <div
              class="recent-event-timeline"
              aria-hidden="true"
            >
              <span class="recent-event-state-icon">
                ${event.symbol}
              </span>
            </div>

            <span
              class="
                health-state-badge
                recent-event-badge
              "
            >
              ${event.label}
            </span>

            <div class="recent-event-content">
              <h3 class="recent-event-title">
                ${event.title}
              </h3>

              <p class="recent-event-description">
                ${event.description}
              </p>
            </div>

            <span
              class="recent-event-chevron"
              aria-hidden="true"
            >
              ›
            </span>
          </li>
        `,
    )
    .join("");
}

const heartbeatGrid = document.querySelector("[data-heartbeat-grid]");
const heartbeatUpdated = document.querySelector("[data-heartbeat-updated]");
// Time labels stay unknown until a history response supplies its window.
const heartbeatTimeLabels = Array(7).fill("—");

const heartbeatCellCount = 30;

function createHeartbeatStates(subsystem) {
  const states = subsystem.heartbeatStates;

  // A current status cannot tell us what happened in earlier minutes.
  // Incomplete history has no reliable cell alignment, so leave it unknown.
  if (!Array.isArray(states) || states.length !== heartbeatCellCount) {
    return Array(heartbeatCellCount).fill("no-data");
  }

  return Array.from(states, normalizeHealthState);
}

function formatHeartbeatState(state) {
  return state
    .split("-")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function renderHeartbeatGrid() {
  if (!heartbeatGrid) {
    return;
  }

  const timeAxis = heartbeatTimeLabels
    .map(
      (time) => `
        <span>${time}</span>
      `,
    )
    .join("");

  const heartbeatRows = systemStatusData.subsystems
    .map((subsystem) => {
      const states = createHeartbeatStates(subsystem);

      const cells = states
        .map(
          (state, index) => `
                <span
                  class="heartbeat-cell"
                  data-health-state="${state}"
                  title="
                    ${subsystem.name}:
                    ${formatHeartbeatState(state)}
                  "
                  aria-label="
                    ${subsystem.name},
                    sample ${index + 1},
                    ${formatHeartbeatState(state)}
                  "
                ></span>
              `,
        )
        .join("");

      return `
            <div class="heartbeat-row">
              <span
                class="heartbeat-subsystem-name"
              >
                ${subsystem.name}
              </span>

              <div
                class="heartbeat-track"
                aria-label="
                  ${subsystem.name}
                  availability history
                "
              >
                ${cells}
              </div>
            </div>
          `;
    })
    .join("");

  heartbeatGrid.innerHTML = `
    <div class="heartbeat-table-header">
      <span class="heartbeat-subsystem-heading">
        Subsystem
      </span>

      <div class="heartbeat-time-axis">
        ${timeAxis}
      </div>
    </div>

    ${heartbeatRows}
  `;
}
function renderHeartbeatUpdated() {
  if (!heartbeatUpdated) {
    return;
  }

  const timestamp = systemStatusData.heartbeatUpdatedAt;

  const updatedAt = timestamp ? new Date(timestamp) : null;

  const hasValidTimestamp =
    updatedAt !== null && Number.isFinite(updatedAt.getTime());

  const state =
    hasValidTimestamp && !systemStatusData.liveStatusUnavailable
      ? "online"
      : "no-data";

  let message = "No history received";

  if (hasValidTimestamp) {
    const updateLabel = systemStatusData.liveStatusUnavailable
      ? "Last received"
      : "Updated";

    const updateTime = updatedAt.toLocaleTimeString("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });

    message = `${updateLabel}: ${updateTime} (${formatRelativeTime(timestamp)})`;
  }

  heartbeatUpdated.innerHTML = `
    <span
      class="health-state-dot"
      data-health-state="${state}"
      aria-hidden="true"
    ></span>

    <span>${message}</span>
  `;
}
const systemSummaryBody = document.querySelector("[data-system-summary]");

function renderSystemSummary() {
  if (!systemSummaryBody) {
    return;
  }

  const counts = getHealthCounts(systemStatusData.subsystems);
  const totalCount = counts.total;
  const onlineCount = counts.online;
  const degradedCount = counts.degraded;
  const offlineCount = counts.offline;
  const noDataCount = counts["no-data"];
  const overallHealth = getOverallHealth(counts);

  const onlinePercentage = getPercentage(onlineCount, totalCount);

  const degradedPercentage = getPercentage(degradedCount, totalCount);

  const offlinePercentage = getPercentage(offlineCount, totalCount);

  const hasCurrentData = totalCount > noDataCount;
  const ringState = overallHealth.state;
  const ringLabel = overallHealth.value;

  const summaryItems = [
    {
      key: "total",
      label: "Total Subsystems",
      value: totalCount,
      state: "info",
      icon: "assets/icons/dashboard/system-summary.svg",
      highlight: false,
    },
    {
      key: "online",
      label: "Online",
      value: `${onlineCount} (${onlinePercentage}%)`,
      state: "online",
      icon: "assets/icons/navigation/telemetry.svg",
      highlight: true,
    },
    {
      key: "degraded",
      label: "Degraded",
      value: `${degradedCount} (${degradedPercentage}%)`,
      state: "degraded",
      icon: "assets/icons/dashboard/warning.svg",
      highlight: true,
    },
    {
      key: "offline",
      label: "Offline",
      value: `${offlineCount} (${offlinePercentage}%)`,
      state: "offline",
      icon: "assets/icons/dashboard/warning.svg",
      highlight: true,
    },
    {
      key: "no-data",
      label: "No Data",
      value: `${noDataCount} (${getPercentage(noDataCount, totalCount)}%)`,
      state: "no-data",
      highlight: true,
    },
    {
      key: "latency",
      label: "Avg. Latency",
      value: systemStatusData.metrics.averageLatency,
      state: "no-data",
      icon: "assets/icons/dashboard/signal.svg",
      highlight: false,
    },
    {
      key: "uptime",
      label: "System Uptime",
      value: systemStatusData.metrics.uptime,
      state: "no-data",
      icon: "assets/icons/dashboard/clock.svg",
      highlight: false,
    },
  ];

  const summaryRows = summaryItems
    .map(
      (item) => `
        <li
          class="system-summary-stat"
          data-summary-stat="${item.key}"
          data-health-state="${item.state}"
        >
         <span
  class="system-summary-stat-icon"
  aria-hidden="true"
></span>

          <span class="system-summary-stat-label">
            ${item.label}
          </span>

          <strong
            class="
              system-summary-stat-value
              ${item.highlight ? "health-state-text" : ""}
            "
          >
            ${item.value}
          </strong>
        </li>
      `,
    )
    .join("");

  const remainingPercentage = 100 - onlinePercentage;

  systemSummaryBody.innerHTML = `
    <div class="system-summary-content">
      <div
        class="system-summary-ring"
        data-health-state="${ringState}"
        role="img"
        aria-label="${ringLabel}: ${hasCurrentData ? `${onlinePercentage}% of subsystems online` : "no current data"}"
      >
        <svg
          class="system-summary-ring-svg"
          viewBox="0 0 120 120"
          aria-hidden="true"
        >
          <circle
            class="system-summary-ring-track"
            cx="60"
            cy="60"
            r="49"
            pathLength="100"
          ></circle>

          <circle
            class="system-summary-ring-value"
            cx="60"
            cy="60"
            r="49"
            pathLength="100"
            stroke-dasharray="
              ${onlinePercentage}
              ${remainingPercentage}
            "
          ></circle>
        </svg>

        <div class="system-summary-ring-label">
          <strong>
            ${hasCurrentData ? `${onlinePercentage}%` : "—"}
          </strong>

          <span>${ringLabel}</span>
          <small>${hasCurrentData ? "Online subsystems" : "No current data"}</small>
        </div>
      </div>

      <ul class="system-summary-stats">
        ${summaryRows}
      </ul>
    </div>

    <div
      class="system-summary-note"
      data-health-state="${ringState}"
    >
      <span
        class="system-summary-note-icon"
        aria-hidden="true"
      ></span>

      <p>
        ${overallHealth.description}
      </p>
    </div>
  `;
}

function renderAll() {
  renderHealthSummary();
  renderSubsystemHealth();
  renderRecentEvents();
  renderHeartbeatGrid();
  renderHeartbeatUpdated();
  renderSystemSummary();
}

renderAll();

function clearSystemStatusData() {
  latestSystemStatusResponse = null;
  systemStatusData.robot = null;
  systemStatusData.subsystems = [];
  systemStatusData.events = [];
  systemStatusData.liveStatusUnavailable = false;
  systemStatusData.metrics = { averageLatency: "—", uptime: "—" };
  applyHeartbeatHistory(null);
}

function renderSystemStatusAvailability(snapshot) {
  if (systemStatusRequestFailed) return;
  const unavailable = [];
  if (heartbeatUnavailable) unavailable.push("heartbeat history");
  if (snapshot.error) unavailable.push("latest telemetry");
  if (unavailable.length) {
    setSystemStatusFeedback(
      "warning",
      "System status loaded, but " +
        unavailable.join(" and ") +
        " could not be loaded.",
    );
  } else {
    setSystemStatusFeedback(null);
  }
}

function updateSystemStatusDistances(snapshot) {
  for (const subsystem of systemStatusData.subsystems) {
    if (subsystem.code !== "ultrasonic-sensors") continue;
    const detail = getSubsystemDetail(
      subsystem,
      snapshot.telemetry,
      snapshot.freshness,
    );
    subsystem.detailLabel = detail.label;
    subsystem.detailValue = detail.value;
  }
}
function receiveSharedSystemStatus(snapshot) {
  const robotSnapshot = window.aegironRobotData.getSnapshot();

  if (!snapshot.robot) {
    if (robotSnapshot.robot) {
      systemStatusRequestFailed = true;
      markLiveSystemStatusUnavailable();
      setSystemStatusFeedback("warning", "System status is unavailable.");
      renderAll();
    }
    return;
  }

  if (snapshot.robot.id !== robotSnapshot.robot?.id) {
    return;
  }

  if (snapshot.error) {
    systemStatusRequestFailed = true;
    markLiveSystemStatusUnavailable();

    setSystemStatusFeedback(
      "error",
      "Could not load system status. Check the backend connection and try again.",
    );

    renderAll();
    return;
  }

  if (!snapshot.response) {
    setSystemStatusFeedback("loading", "Loading system status...");
    renderAll();
    return;
  }

  applySystemStatusResponse(snapshot.response, robotSnapshot);

  systemStatusRequestFailed = false;

  renderSystemStatusAvailability(robotSnapshot);
  renderAll();
}
function receiveSystemStatusSnapshot(snapshot) {
  const changedRobot = systemStatusData.robot?.id !== snapshot.robot?.id;
  if (changedRobot) {
    systemStatusRobotVersion += 1;
    lastHeartbeatRequestAt = null;
    pendingHeartbeatRefresh = false;
    heartbeatUnavailable = false;
    systemStatusRequestFailed = false;
    clearSystemStatusData();
  }
  systemStatusData.robot = snapshot.robot;
  if (!snapshot.robot) {
    clearSystemStatusData();
    if (snapshot.error)
      setSystemStatusFeedback(
        "error",
        "Could not load robot data. Check the backend connection and try again.",
      );
    else if (!snapshot.hasLoaded || snapshot.isLoading)
      setSystemStatusFeedback("loading", "Loading system status...");
    else setSystemStatusFeedback("empty", "No robots are configured.");
    renderAll();
    return;
  }
  updateSystemStatusDistances(snapshot);
  if (
    !snapshot.isLoading &&
    snapshot.hasLoaded &&
    latestSystemStatusResponse !== null
  ) {
    renderSystemStatusAvailability(snapshot);
  }
  renderAll();
  if (
    snapshot.hasLoaded &&
    !snapshot.isLoading &&
    (lastHeartbeatRequestAt === null ||
      Date.now() - lastHeartbeatRequestAt >= HEARTBEAT_REFRESH_INTERVAL_MS)
  ) {
    void refreshHeartbeatHistory(
      window.aegironRobotApi,
      lastHeartbeatRequestAt === null,
    ).catch((error) => {
      console.error("Could not refresh heartbeat history:", error);
    });
  }
}
async function loadHeartbeatHistory(api) {
  const snapshot = window.aegironRobotData.getSnapshot();
  const robot = snapshot.robot;

  if (!robot) {
    return;
  }

  const requestVersion = systemStatusRobotVersion;

  const isCurrent = () => {
    return (
      requestVersion === systemStatusRobotVersion &&
      robot.id === window.aegironRobotData.getSnapshot().robot?.id
    );
  };

  lastHeartbeatRequestAt = Date.now();

  let response = null;

  try {
    response = await api.getRobotHeartbeatHistory(robot.id);
  } catch {
    response = null;
  }

  if (!isCurrent()) {
    return;
  }

  heartbeatUnavailable = response === null;

  applyHeartbeatHistory(response);

  if (latestSystemStatusResponse !== null) {
    renderSystemStatusAvailability(window.aegironRobotData.getSnapshot());
  }

  renderAll();
}
async function refreshHeartbeatHistory(api, queueIfBusy = false) {
  if (isHeartbeatRefreshRunning) {
    if (queueIfBusy) {
      pendingHeartbeatRefresh = true;
    }

    return;
  }

  isHeartbeatRefreshRunning = true;

  try {
    do {
      pendingHeartbeatRefresh = false;

      await loadHeartbeatHistory(api);

      const snapshot = window.aegironRobotData.getSnapshot();

      if (!snapshot.robot || !snapshot.hasLoaded || snapshot.isLoading) {
        break;
      }
    } while (pendingHeartbeatRefresh);
  } finally {
    isHeartbeatRefreshRunning = false;
  }
}
function markLiveSystemStatusUnavailable() {
  systemStatusData.liveStatusUnavailable = true;
  systemStatusData.subsystems = systemStatusData.subsystems.map(
    (subsystem) => ({
      ...subsystem,
      status: "no-data",
      heartbeat: "—",
      detailValue: "—",
    }),
  );
  systemStatusData.metrics = {
    averageLatency: "—",
    uptime: "—",
  };
}

if (typeof window !== "undefined") {
  if (
    !window.aegironRobotApi ||
    !window.aegironRobotData ||
    !window.aegironSystemStatusData
  ) {
    setSystemStatusFeedback(
      "error",
      "Robot data service could not be loaded.",
    );
  } else {
    const data = window.aegironRobotData;
    const statusData = window.aegironSystemStatusData;

    data.subscribe(receiveSystemStatusSnapshot);
    receiveSystemStatusSnapshot(data.getSnapshot());

    statusData.subscribe(receiveSharedSystemStatus);
    receiveSharedSystemStatus(statusData.getSnapshot());

    statusData.start();

    window.setInterval(() => {
      const snapshot = data.getSnapshot();

      if (
        latestSystemStatusResponse &&
        !systemStatusRequestFailed &&
        latestSystemStatusResponse.robot?.id === snapshot.robot?.id
      ) {
        applySystemStatusResponse(
          latestSystemStatusResponse,
          snapshot,
        );
      } else {
        updateSystemStatusDistances(snapshot);
      }

      renderAll();
    }, 1000);
  }
}
