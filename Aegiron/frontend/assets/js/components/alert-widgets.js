(function initializeAlertWidgets(global) {
  const data = global.aegironAlertData;
  const labels = { pending: "Pending", "under-review": "Under review", verified: "Verified", "false-positive": "False positive" };
  const node = (tag, className, text) => {
    const element = document.createElement(tag); element.className = className; element.textContent = text; return element;
  };
  const time = (value) => new Date(value).toLocaleString();
  const detailsUrl = (robotId, alertId) => `detection-details.html?robotId=${encodeURIComponent(robotId)}&alertId=${encodeURIComponent(alertId)}`;
  function message(snapshot) {
    return snapshot.error ? "Alerts unavailable. Please retry."
      : !snapshot.robotId ? "No robot selected"
      : snapshot.isLoading && !snapshot.response ? "Loading alerts…" : "No alerts recorded";
  }
  function render(snapshot) {
    const response = snapshot.response;
    for (const badge of document.querySelectorAll("[data-alert-count]")) {
      const count = response ? response.summary.pending + response.summary["under-review"] : null;
      badge.textContent = count === null ? "—" : String(count);
      badge.hidden = count === 0;
      badge.title = count === null ? message(snapshot) : `${count} alerts awaiting review${snapshot.autoRefresh ? "" : " (refresh paused)"}`;
      badge.setAttribute("aria-label", badge.title);
    }
    for (const element of document.querySelectorAll("[data-alert-summary]")) {
      element.textContent = response ? String(response.summary[element.dataset.alertSummary]) : "—";
    }
    for (const panel of document.querySelectorAll("[data-latest-alert]")) {
      const target = panel.querySelector("[data-alert-content]");
      const alert = response?.alerts[0];
      panel.dataset.severity = alert?.severity ?? "none";
      if (!alert) { target.replaceChildren(node("p", "latest-alert-description", message(snapshot))); continue; }
      const title = node("h3", "latest-alert-message", alert.detection.objectType);
      const confidence = node("p", "latest-alert-confidence", `Model confidence: ${(alert.detection.confidence * 100).toFixed(1)}%`);
      const status = node("p", "latest-alert-description", labels[alert.status]);
      const source = node("p", "latest-alert-description", `${alert.detection.camera.code} — ${alert.detection.camera.name}`);
      const detected = node("p", "latest-alert-description", `Detected: ${time(alert.detection.detectedAt)}`);
      const note = node("p", "latest-alert-description", "Latest recorded alert; not a live detection indicator.");
      const link = node("a", "latest-alert-details-link", "View detection details"); link.href = detailsUrl(snapshot.robotId, alert.id);
      target.replaceChildren(title, confidence, status, source, detected, note, link);
    }
    for (const list of document.querySelectorAll("[data-recent-alerts]")) {
      const alerts = response?.alerts.slice(0, 3) ?? [];
      if (!alerts.length) { list.replaceChildren(node("li", "recent-alert-item", message(snapshot))); continue; }
      list.replaceChildren(...alerts.map((alert) => {
        const item = node("li", "recent-alert-item", ""); item.dataset.severity = alert.severity;
        item.dataset.reviewStatus = alert.status === "pending" ? "unverified" : alert.status;
        const date = node("time", "recent-alert-time", time(alert.detection.detectedAt)); date.dateTime = alert.detection.detectedAt;
        const link = node("a", "recent-alert-message", alert.detection.objectType); link.href = detailsUrl(snapshot.robotId, alert.id);
        item.append(node("span", "recent-alert-warning-icon", "!"), link,
          date, node("span", "recent-alert-status", labels[alert.status]));
        return item;
      }));
    }
  }
  global.aegironAlertWidgets = Object.freeze({ labels, time, node, message, render, detailsUrl });
  data.subscribe(render); render(data.getSnapshot());
  document.addEventListener("component:loaded", () => render(data.getSnapshot()));
  global.addEventListener("pagehide", () => data.stop());
  global.addEventListener("pageshow", (event) => { if (event.persisted) data.start(); });
  data.start();
})(window);
