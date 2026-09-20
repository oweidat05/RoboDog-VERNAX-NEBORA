(function initializeSystemMeta(global) {
  const containerSelector = "[data-system-meta-container]";
  if (!document.querySelector(containerSelector)) return;

  const data = global.aegironRobotData;
  let snapshot = data.getSnapshot();
  let renderTimer = null;

  function getQuality() {
    const quality = global.aegironReadings.getFreshReading(
      snapshot,
      "communication",
      "qualityPercentage",
    );

    if (quality === null || quality < 0 || quality > 100) {
      return null;
    }

    return quality;
  }

  function render() {
    const quality = getQuality();
    // These are UI bands for robot communication quality, not laptop Wi-Fi RSSI.
    const { level, label: signalLabel } = global.aegironReadings.getCommunicationState(quality);
    const description = quality === null ? "No current communication data"
      : `${signalLabel} (${quality.toFixed(1)}% communication quality)`;

    document.querySelectorAll(containerSelector).forEach((container) => {
      const code = container.querySelector("[data-system-robot-code]");
      const label = container.querySelector("[data-system-connection-label]");
      const icon = container.querySelector("[data-system-connection-icon]");
      if (code) code.textContent = snapshot.robot?.code ?? "—";
      if (label) {
        label.textContent = signalLabel;
        label.dataset.signalLevel = level;
        label.setAttribute("title", description);
      }
      if (icon) {
        icon.setAttribute("src", `assets/icons/dashboard/wifi-${level}.svg`);
        icon.setAttribute("alt", description);
        icon.setAttribute("title", description);
      }
    });
  }

  function update(snapshotValue) {
    snapshot = snapshotValue;
    render();
    // Local display expiry only: the data manager owns all network polling.
    if (snapshot.telemetry !== null && renderTimer === null) {
      renderTimer = global.setInterval(render, 1000);
    } else if (snapshot.telemetry === null && renderTimer !== null) {
      global.clearInterval(renderTimer);
      renderTimer = null;
    }
  }

  document.addEventListener("component:loaded", (event) => {
    if (event.detail?.name === "system-meta") render();
  });
  document.addEventListener("change", (event) => {
    if (!event.target.matches?.("[data-system-meta-source]")) return;
    data.selectRobot(event.target.value);
  });

  data.subscribe(update);
  const selectedId = document.querySelector("[data-system-meta-source]")?.value;
  if (selectedId) data.selectRobot(selectedId);
  update(data.getSnapshot());
  data.start();
})(window);
