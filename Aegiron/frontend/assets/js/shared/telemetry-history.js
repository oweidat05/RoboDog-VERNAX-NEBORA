(function initializeTelemetryHistory(global) {
  function getTelemetryHistorySeries(history, group, field) {
    const samples = history?.samples ?? [];

    return samples.map((sample) => {
      const value = sample?.[group]?.[field];

      const observedAt = sample?.fieldMetadata?.[group]?.[field]?.observedAt;

      const time = Date.parse(observedAt);

      if (!Number.isFinite(value) || !Number.isFinite(time)) {
        return {
          time: null,
          value: null,
        };
      }

      return {
        time,
        value,
      };
    });
  }
  function buildTelemetryHistoryPath(history, series, minimum, maximum) {
    const start = Date.parse(history?.windowStart);
    const end = Date.parse(history?.windowEnd);
    const bucketMs = history?.effectiveBucketSeconds * 1000;

    if (
      ![start, end, bucketMs, minimum, maximum].every(Number.isFinite) ||
      end <= start ||
      bucketMs <= 0 ||
      maximum <= minimum
    ) {
      return "";
    }

    const commands = [];
    let previousBucket = null;

    for (const point of series) {
      if (
        !Number.isFinite(point.time) ||
        !Number.isFinite(point.value) ||
        point.time < start ||
        point.time >= end
      ) {
        previousBucket = null;
        continue;
      }

      const bucket = Math.floor((point.time - start) / bucketMs);

      const x = 36 + ((point.time - start) / (end - start)) * 374;
      const y = 132 - ((point.value - minimum) / (maximum - minimum)) * 120;

      const position = `${x.toFixed(2)} ${y.toFixed(2)}`;
      const connected =
        previousBucket !== null && bucket === previousBucket + 1;

      if (connected) {
        commands.push(`L ${position}`);
      } else {
        commands.push(`M ${position} L ${position}`);
      }

      previousBucket = bucket;
    }

    return commands.join(" ");
  }
  function renderTelemetryChartLabels(
    panel,
    history,
    minimum,
    maximum,
    unit = "°",
  ) {
    const labels = panel.querySelector("[data-chart-labels]");
    const start = Date.parse(history?.windowStart);
    const end = Date.parse(history?.windowEnd);
    const svgNamespace = "http://www.w3.org/2000/svg";

    labels.replaceChildren();

    if (
      ![start, end, minimum, maximum].every(Number.isFinite) ||
      end <= start ||
      maximum <= minimum
    ) {
      return;
    }

    function addLabel(x, y, text, anchor) {
      const label = document.createElementNS(svgNamespace, "text");

      label.setAttribute("x", String(x));
      label.setAttribute("y", String(y));
      label.setAttribute("text-anchor", anchor);
      label.textContent = text;

      labels.append(label);
      return label;
    }

    for (let index = 0; index <= 4; index += 1) {
      const value = maximum - ((maximum - minimum) * index) / 4;

      addLabel(28, 15 + index * 30, `${value.toFixed(1)}${unit}`, "end");
    }

    for (let index = 0; index <= 5; index += 1) {
      const time = new Date(start + ((end - start) * index) / 5);
      const text = time.toLocaleTimeString("en-GB", {
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      });

      const anchor = index === 0 ? "start" : index === 5 ? "end" : "middle";

      const label = addLabel(36 + (374 * index) / 5, 143, text, anchor);

      const title = document.createElementNS(svgNamespace, "title");
      title.textContent = time.toLocaleString("en-GB");
      label.append(title);
    }
  }
  function renderOrientationHistory(panel, history, historyError = null) {
    if (!panel) {
      return;
    }

    const message = panel.querySelector("[data-chart-message]");

    panel.querySelectorAll("path[data-axis]").forEach((path) => {
      path.setAttribute("d", "");
    });

    panel.querySelector("[data-chart-labels]").replaceChildren();
    message.hidden = false;

    if (historyError) {
      message.textContent = historyError;
      return;
    }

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
      roll: getTelemetryHistorySeries(
        history,
        "orientation",
        "rollDeg",
      ),
      pitch: getTelemetryHistorySeries(
        history,
        "orientation",
        "pitchDeg",
      ),
      yaw: getTelemetryHistorySeries(
        history,
        "orientation",
        "yawDeg",
      ),
    };

    const values = Object.values(series)
      .flat()
      .filter(
        (point) =>
          Number.isFinite(point.value) &&
          Number.isFinite(point.time) &&
          point.time >= start &&
          point.time < end,
      )
      .map((point) => point.value);

    if (values.length === 0) {
      message.textContent = "No orientation readings in this time range.";
      return;
    }

    const lowest = Math.min(...values);
    const highest = Math.max(...values);
    const padding = Math.max((highest - lowest) * 0.1, 1);
    const minimum = lowest - padding;
    const maximum = highest + padding;

    for (const [axis, points] of Object.entries(series)) {
      const path = panel.querySelector(`path[data-axis="${axis}"]`);

      path.setAttribute(
        "d",
        buildTelemetryHistoryPath(
          history,
          points,
          minimum,
          maximum,
        ),
      );
    }
    renderTelemetryChartLabels(panel, history, minimum, maximum);
    message.textContent = "";
    message.hidden = true;
  }
  global.aegironTelemetryHistory = Object.freeze({
    getTelemetryHistorySeries,
    buildTelemetryHistoryPath,
    renderTelemetryChartLabels,
    renderOrientationHistory,
  });
})(window);
