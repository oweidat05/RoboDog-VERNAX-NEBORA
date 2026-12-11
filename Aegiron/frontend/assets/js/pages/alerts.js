(function initializeAlertsPage(global) {
  const data = global.aegironAlertData;
  const { node, labels, time, message, detailsUrl } = global.aegironAlertWidgets;
  const table = document.querySelector("[data-alerts-table-body]");
  const pagination = document.querySelector("[data-alerts-pagination]");
  const summary = document.querySelector("[data-results-summary]");
  const form = document.querySelector("[data-alerts-filter-form]");
  const pageSize = document.querySelector("[data-page-size]");
  const auto = document.querySelector("[data-auto-refresh]");
  const exportButton = document.querySelector("[data-alerts-export]");
  const retry = document.querySelector("[data-alerts-refresh]");
  const previous = node("button", "pagination-button", "Previous");
  const next = node("button", "pagination-button", "Next");
  const pageSummary = node("span", "pagination-summary", "");
  previous.type = next.type = "button";
  pagination.replaceChildren(previous, pageSummary, next);
  let searchTimer = null, downloadUrl = null;
  const controls = { status: document.getElementById("alert-status"), confidence: document.getElementById("alert-confidence"),
    search: document.getElementById("alert-search"), range: document.getElementById("alert-range") };
  function filters() {
    global.clearTimeout(searchTimer);
    data.setQuery({ page: 1, ...Object.fromEntries(Object.entries(controls).map(([key, control]) => [key, control.value.trim()])) });
  }
  function changePage(direction) {
    const { response, isLoading, query } = data.getSnapshot();
    if (isLoading || !response) return;
    const lastPage = Math.max(1, response.totalPages);
    const page = direction < 0 ? Math.min(query.page - 1, lastPage) : query.page + 1;
    if (page >= 1 && page <= lastPage) data.setQuery({ page });
  }
  previous.addEventListener("click", () => changePage(-1));
  next.addEventListener("click", () => changePage(1));

  function render(snapshot) {
    const response = snapshot.response, records = response?.alerts ?? [];
    const active = document.activeElement;
    const focusedAlertId = table.contains(active) ? active.dataset.alertId : null;
    const sameRobot = table.dataset.robotId === snapshot.robotId;
    let matchingLink = null;
    table.replaceChildren(...(records.length ? records.map((alert) => {
      const row = node("tr", "", ""); row.dataset.severity = alert.severity;
      const severity = node("td", "", ""), icon = node("span", "alerts-row-severity", "!"); icon.title = alert.severity; severity.append(icon);
      const status = node("td", "", ""), badge = node("span", "alert-status-badge alerts-status-badge", labels[alert.status]);
      badge.dataset.status = alert.status; status.append(badge);
      const actions = node("td", "", ""), details = node("a", "alerts-details-button", "Details");
      details.dataset.alertId = alert.id;
      if (sameRobot && focusedAlertId === alert.id) matchingLink = details;
      details.href = detailsUrl(snapshot.robotId, alert.id); actions.append(details);
      row.append(severity, node("td", "", alert.publicId), node("td", "", time(alert.createdAt)),
        node("td", "", alert.detection.objectType), node("td", "", (alert.detection.confidence * 100).toFixed(1) + "%"),
        node("td", "", alert.detection.camera.code + " — " + alert.detection.camera.name), status, actions);
      return row;
    }) : [(() => { const row = node("tr", "", ""), cell = node("td", "", response ? "No matching alerts" : message(snapshot));
      cell.colSpan = 8; row.append(cell); return row; })()]));
    table.dataset.robotId = snapshot.robotId ?? "";
    const count = response?.totalCount ?? 0;
    const first = count && records.length ? (response.page - 1) * response.pageSize + 1 : 0;
    summary.textContent = response
      ? "Showing " + first + "–" + (first ? first + records.length - 1 : 0) + " of " + count + " matching alerts. "
        + (snapshot.autoRefresh ? "Auto refresh on" : "Refresh paused") + ". Updated " + time(response.evaluatedAt)
      : message(snapshot);
    previous.setAttribute("aria-disabled", String(snapshot.isLoading || snapshot.query.page <= 1 || !response));
    next.setAttribute("aria-disabled", String(snapshot.isLoading || !response || response.page >= response.totalPages));
    pageSummary.textContent = response?.totalPages === 0 ? "0 pages"
      : "Page " + snapshot.query.page + " of " + (response?.totalPages ?? "—");
    exportButton.disabled = snapshot.isLoading || !records.length;
    retry.disabled = snapshot.isLoading || !snapshot.robotId || [401, 403].includes(snapshot.error?.status);
    if (focusedAlertId && ![401, 403].includes(snapshot.error?.status)) {
      if (matchingLink) matchingLink.focus({ preventScroll: true });
      else summary.focus();
    }
  }
  for (const [key, control] of Object.entries(controls)) {
    control.addEventListener(key === "search" ? "input" : "change", () => {
      if (key !== "search") return filters();
      global.clearTimeout(searchTimer); searchTimer = global.setTimeout(filters, 300);
    });
  }
  form.addEventListener("submit", (event) => { event.preventDefault(); filters(); });
  form.addEventListener("reset", () => { global.clearTimeout(searchTimer); global.setTimeout(filters, 0); });
  pageSize.addEventListener("change", () => data.setQuery({ page: 1, pageSize: Number(pageSize.value) }));
  auto.addEventListener("change", () => data.setAutoRefresh(auto.checked));
  retry.addEventListener("click", () => { void data.refresh(); });
  function cell(value) {
    let text = String(value ?? "");
    if (/^[\s]*[=+@-]/.test(text)) text = "'" + text;
    return '"' + text.replaceAll('"', '""') + '"';
  }
  exportButton.addEventListener("click", () => {
    const snapshot = data.getSnapshot(), response = snapshot.response;
    if (snapshot.isLoading || !response?.alerts.length) return;
    const rows = [["Alert ID", "Created at (UTC)", "Detected at (UTC)", "Object", "Confidence (%)", "Camera", "Status", "Severity"],
      ...response.alerts.map((alert) => [alert.publicId, alert.createdAt, alert.detection.detectedAt,
        alert.detection.objectType, (alert.detection.confidence * 100).toFixed(1), alert.detection.camera.code, labels[alert.status], alert.severity])];
    if (downloadUrl) URL.revokeObjectURL(downloadUrl);
    downloadUrl = URL.createObjectURL(new Blob(["\uFEFF" + rows.map((row) => row.map(cell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
    const link = node("a", "", ""); link.href = downloadUrl;
    link.download = "aegiron-alerts-page-" + response.page + ".csv"; document.body.append(link); link.click(); link.remove();
  });
  global.addEventListener("pagehide", () => { global.clearTimeout(searchTimer); if (downloadUrl) URL.revokeObjectURL(downloadUrl); downloadUrl = null; });
  data.setQuery({ pageSize: Number(pageSize.value) });
  data.subscribe(render); render(data.getSnapshot());
})(window);
