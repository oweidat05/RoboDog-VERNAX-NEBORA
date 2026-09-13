// Display fixtures only. API integration will replace this data explicitly.
const systemStatusData = {
  subsystems: [
    {
      id: "robot-controller",
      name: "Robot Controller",
      description: "Main control unit",
      status: "online",
      icon:
        "assets/icons/dashboard/controller.svg",
      heartbeat: "2s ago",
      detailLabel: "Uptime",
      detailValue: "2h 35m",
      lastFault: "—"
    },
    {
      id: "controller-link",
      name: "Controller Link",
      description: "Wireless comms link",
      status: "online",
      icon:
        "assets/icons/dashboard/wifi.svg",
      heartbeat: "1s ago",
      detailLabel: "Latency",
      detailValue: "32 ms",
      lastFault: "—"
    },
    {
      id: "esp32-cam",
      name: "ESP32-CAM",
      description: "Vision subsystem",
      status: "online",
      icon:
        "assets/icons/dashboard/camera.svg",
      heartbeat: "1s ago",
      detailLabel: "Uptime",
      detailValue: "2h 32m",
      lastFault: "—"
    },
    {
      id: "ultrasonic-sensors",
      name: "Ultrasonic Sensors",
      description: "Four-direction obstacle sensing",
      status: "online",
      icon:
        "assets/icons/dashboard/obstacle.svg",
      heartbeat: "1s ago",
      detailLabel: "Uptime",
      detailValue: "2h 30m",
      lastFault: "—"
    },
    {
      id: "ai-worker",
      name: "AI Worker",
      description: "Model inference engine",
      status: "degraded",
      icon:
        "assets/icons/dashboard/ai-worker.svg",
      heartbeat: "5s ago",
      detailLabel: "Uptime",
      detailValue: "2h 10m",
      lastFault: "High CPU Load"
    },
    {
      id: "backend-server",
      name: "Backend Server",
      description: "API & core services",
      status: "online",
      icon:
        "assets/icons/dashboard/system-summary.svg",
      heartbeat: "2s ago",
      detailLabel: "Uptime",
      detailValue: "2h 35m",
      lastFault: "—"
    },
    {
      id: "database",
      name: "Database",
      description: "Data storage service",
      status: "online",
      icon:
        "assets/icons/dashboard/storage.svg",
      heartbeat: "2s ago",
      detailLabel: "Uptime",
      detailValue: "2h 35m",
      lastFault: "—"
    },
    {
      id: "storage",
      name: "Storage",
      description: "File & log storage",
      status: "online",
      icon:
        "assets/icons/dashboard/storage.svg",
      heartbeat: "3s ago",
      detailLabel: "Uptime",
      detailValue: "2h 35m",
      lastFault: "—"
    },
    {
      id: "gps-sensor",
      name: "GPS Sensor",
      description: "Location tracking",
      status: "online",
      icon:
        "assets/icons/dashboard/location.svg",
      heartbeat: "1s ago",
      detailLabel: "Uptime",
      detailValue: "2h 30m",
      lastFault: "—"
    },
   
    {
      id: "network-health",
      name: "Network Health",
      description: "Connectivity monitor",
      status: "online",
      icon:
        "assets/icons/dashboard/signal.svg",
      heartbeat: "1s ago",
      detailLabel: "Latency",
      detailValue: "18 ms",
      lastFault: "—"
    }
   ],

  events: [
  
    {
      id: "event-002",
      state: "degraded",
      label: "DEGRADED",
      symbol: "!",
      time: "14:25:42",
      date: "May 20",
      timestamp:
        "2025-05-20T14:25:42",
      title:
        "AI Worker high CPU load",
      description:
        "CPU usage above 85%"
    },
    {
      id: "event-003",
      state: "recovery",
      label: "RECOVERY",
      symbol: "✓",
      time: "14:20:33",
      date: "May 20",
      timestamp:
        "2025-05-20T14:20:33",
      title:
        "Controller Link restored",
      description:
        "Latency normal"
    },
    {
      id: "event-004",
      state: "recovery",
      label: "RECOVERY",
      symbol: "✓",
      time: "14:18:07",
      date: "May 20",
      timestamp:
        "2025-05-20T14:18:07",
      title:
        "ESP32-CAM stream stable",
      description:
        "Frame rate normalized"
    },
    {
      id: "event-005",
      state: "degraded",
      label: "DEGRADED",
      symbol: "!",
      time: "14:12:50",
      date: "May 20",
      timestamp:
        "2025-05-20T14:12:50",
      title:
        "Network latency high",
      description:
        "Latency above 100ms"
    },
    {
      id: "event-006",
      state: "recovery",
      label: "RECOVERY",
      symbol: "✓",
      time: "14:05:21",
      date: "May 20",
      timestamp:
        "2025-05-20T14:05:21",
      title:
        "Backend Server healthy",
      description:
        "All services operational"
    }
   ],

  metrics: {
    averageLatency: "22 ms",
    uptime: "2h 35m 18s"
  }
};


const healthSummaryContainer =
  document.querySelector(
    "[data-health-summary]"
  );

function normalizeHealthState(state) {
  return ["online", "degraded", "offline", "no-data"].includes(state)
    ? state
    : "no-data";
}

function getHealthCounts(subsystems) {
  const counts = {
    total: subsystems.length,
    online: 0,
    degraded: 0,
    offline: 0,
    "no-data": 0
  };

  for (const subsystem of subsystems) {
    counts[normalizeHealthState(subsystem.status)] += 1;
  }

  return counts;
}

function getPercentage(count, total) {
  if (total === 0) {
    return 0;
  }

  return Math.round(
    (count / total) * 100
  );
}

// The card, ring, and note must use the same policy. Missing data is
// uncertainty, while an explicitly reported fault still takes priority.
function getOverallHealth(counts) {
  const missingDataNote = counts["no-data"] > 0
    ? ` ${counts["no-data"]} with no current data.`
    : "";

  if (counts.offline > 0) {
    return {
      value: "Critical",
      state: "offline",
      description:
        `${counts.offline} offline. Attention required.${missingDataNote}`
    };
  }

  if (counts.degraded > 0) {
    return {
      value: "Degraded",
      state: "degraded",
      description:
        `${counts.degraded} reporting degraded health.${missingDataNote}`
    };
  }

  if (counts.total === 0 || counts["no-data"] > 0) {
    return {
      value: "Unknown",
      state: "no-data",
      description: counts.total === 0 || counts["no-data"] === counts.total
        ? "No current subsystem data"
        : `${counts["no-data"]} of ${counts.total} with no current data`
    };
  }

  return {
    value: "Excellent",
    state: "online",
    description:
      "All subsystems reporting online"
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
      description:
        `${counts["no-data"]} with no current data`,
      state: "info"
    },
    {
      key: "online",
      title: "Online",
      value: onlineCount,
      description:
        `${getPercentage(
          onlineCount,
          totalCount
        )}% of subsystems`,
      state: "online"
    },
    {
      key: "degraded",
      title: "Degraded",
      value: degradedCount,
      description:
        `${getPercentage(
          degradedCount,
          totalCount
        )}% of subsystems`,
      state: "degraded"
    },
    {
      key: "offline",
      title: "Offline",
      value: offlineCount,
      description:
        `${getPercentage(
          offlineCount,
          totalCount
        )}% of subsystems`,
      state: "offline"
    },
    {
      key: "healthy",
      title: "Overall Health",
      value: overallHealth.value,
      description:
        overallHealth.description,
      state: overallHealth.state
    }
  ];

  healthSummaryContainer.innerHTML =
    summaryCards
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
        `
      )
      .join("");
}

renderHealthSummary();
const subsystemList =
  document.querySelector(
    "[data-subsystem-list]"
  );

const healthStateLabels = {
  online: "Online",
  degraded: "Degraded",
  offline: "Offline",
  "no-data": "No Data"
};

function renderSubsystemHealth() {
  if (!subsystemList) {
    return;
  }

  subsystemList.innerHTML =
    systemStatusData.subsystems
      .map(
        (subsystem) => `
          <article
  class="subsystem-health-card"
  data-health-state="${normalizeHealthState(subsystem.status)}"
  data-subsystem-id="${subsystem.id}"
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
        `
      )
      .join("");
}

renderSubsystemHealth();
const recentEventsList =
  document.querySelector(
    "[data-events-list]"
  );

function renderRecentEvents() {
  if (!recentEventsList) {
    return;
  }

  recentEventsList.innerHTML =
    systemStatusData.events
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
        `
      )
      .join("");
}

renderRecentEvents();
const heartbeatGrid =
  document.querySelector(
    "[data-heartbeat-grid]"
  );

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
    .map(
      (word) =>
        word.charAt(0).toUpperCase() +
        word.slice(1)
    )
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
      `
    )
    .join("");

  const heartbeatRows =
    systemStatusData.subsystems
      .map(
        (subsystem) => {
          const states =
            createHeartbeatStates(
              subsystem
            );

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
              `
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
        }
      )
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

renderHeartbeatGrid();
const systemSummaryBody =
  document.querySelector(
    "[data-system-summary]"
  );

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

  const onlinePercentage =
    getPercentage(
      onlineCount,
      totalCount
    );

  const degradedPercentage =
    getPercentage(
      degradedCount,
      totalCount
    );

  const offlinePercentage =
    getPercentage(
      offlineCount,
      totalCount
    );

  const hasCurrentData = totalCount > noDataCount;
  const ringState = overallHealth.state;
  const ringLabel = overallHealth.value;

  const summaryItems = [
    {
      key: "total",
      label: "Total Subsystems",
      value: totalCount,
      state: "info",
      icon:
        "assets/icons/dashboard/system-summary.svg",
      highlight: false
    },
    {
      key: "online",
      label: "Online",
      value:
        `${onlineCount} (${onlinePercentage}%)`,
      state: "online",
      icon:
        "assets/icons/navigation/telemetry.svg",
      highlight: true
    },
    {
      key: "degraded",
      label: "Degraded",
      value:
        `${degradedCount} (${degradedPercentage}%)`,
      state: "degraded",
      icon:
        "assets/icons/dashboard/warning.svg",
      highlight: true
    },
    {
      key: "offline",
      label: "Offline",
      value:
        `${offlineCount} (${offlinePercentage}%)`,
      state: "offline",
      icon:
        "assets/icons/dashboard/warning.svg",
      highlight: true
    },
    {
      key: "no-data",
      label: "No Data",
      value:
        `${noDataCount} (${getPercentage(noDataCount, totalCount)}%)`,
      state: "no-data",
      highlight: true
    },
    {
      key: "latency",
      label: "Avg. Latency",
      value:
        systemStatusData.metrics
          .averageLatency,
      state: "no-data",
      icon:
        "assets/icons/dashboard/signal.svg",
      highlight: false
    },
    {
      key: "uptime",
      label: "System Uptime",
      value:
        systemStatusData.metrics.uptime,
      state: "no-data",
      icon:
        "assets/icons/dashboard/clock.svg",
      highlight: false
    }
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
              ${
                item.highlight
                  ? "health-state-text"
                  : ""
              }
            "
          >
            ${item.value}
          </strong>
        </li>
      `
    )
    .join("");

  const remainingPercentage =
    100 - onlinePercentage;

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

renderSystemSummary();
