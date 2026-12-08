(function connectLiveTelemetry() {
  const data = window.aegironRobotData;
  const statusData = window.aegironSystemStatusData;
  const renderHealth = () => window.aegironSubsystemStatus.renderCards(
    document, statusData.getSnapshot().response,
  );
  const render = () => {
    window.aegironTelemetryWidgets.render(document, data.getSnapshot());
    renderHealth();
  };
  data.subscribe(render);
  statusData.subscribe(renderHealth);
  render();
  statusData.start();
  // Display expiry only; no additional network requests.
  window.setInterval(render, 1000);
})();
