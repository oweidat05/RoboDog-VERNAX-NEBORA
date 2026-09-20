(function initializeSubsystemStatus(global) {
  const labels = {
    online: "Online",
    degraded: "Degraded",
    offline: "Offline",
    "no-data": "No Data",
  };

  const descriptions = {
    online: "Latest health report: online",
    degraded: "Latest health report: degraded",
    offline: "Latest health report: offline",
    "no-data": "No current status data",
  };

  function renderCards(root, response) {
    const subsystems = response?.subsystems ?? [];
    const now = Date.now();

    for (const card of root.querySelectorAll("[data-subsystem-code]")) {
      const subsystem = subsystems.find((item) => {
        return item.code === card.dataset.subsystemCode;
      });

      const state = global.aegironReadings.getFreshHealthState(
        subsystem,
        response?.freshness,
        now,
      );

      card.dataset.status = state;

      const stateElement = card.querySelector(".status-card-state");
      const descriptionElement = card.querySelector(
        ".status-card-description",
      );

      if (stateElement) {
        stateElement.textContent = labels[state];
      }

      if (descriptionElement) {
        descriptionElement.textContent = descriptions[state];
      }
    }
  }

  global.aegironSubsystemStatus = Object.freeze({
    renderCards,
  });
})(window);