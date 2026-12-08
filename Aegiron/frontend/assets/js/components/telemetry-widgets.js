(function initializeTelemetryWidgets(global) {
  const missingColor = "#778ba3";
  const snapshots = new WeakMap();
  const boundButtons = new WeakSet();

  function text(root, selector, value) {
    root.querySelectorAll(selector).forEach((node) => {
      node.textContent = value;
    });
  }

  function reading(snapshot, group, field) {
    const value = global.aegironReadings.getFreshReading(
      snapshot,
      group,
      field,
    );
    if (value === null) return null;
    if (
      (field === "percentage" || field === "qualityPercentage") &&
      (value < 0 || value > 100)
    )
      return null;
    if ((group === "distanceSensors" || field === "voltageV") && value < 0)
      return null;
    return value;
  }

  function meter(node, value, maximum, label, unit) {
    node.setAttribute("role", value === null ? "img" : "meter");
    node.setAttribute(
      "aria-label",
      value === null ? `${label}: No current data` : label,
    );
    if (value === null) {
      for (const attribute of [
        "aria-valuemin",
        "aria-valuemax",
        "aria-valuenow",
        "aria-valuetext",
      ])
        node.removeAttribute(attribute);
    } else {
      node.setAttribute("aria-valuemin", "0");
      node.setAttribute("aria-valuemax", String(maximum));
      node.setAttribute("aria-valuenow", String(value));
      node.setAttribute("aria-valuetext", `${value} ${unit}`);
    }
  }

  function percentage(root, snapshot, metric, group, field, label) {
    const value = reading(snapshot, group, field);
    const communication = group === "communication";
    const signal = global.aegironReadings.getCommunicationState(value);
    const color = communication
      ? signal.color
      : value === null
        ? missingColor
        : "#20d866";
    for (const card of root.querySelectorAll(`[data-metric="${metric}"]`)) {
      card.dataset.readingState = value === null ? "no-data" : "available";
      text(
        card,
        "[data-metric-value], .battery-indicator__value, .progress-ring__value",
        value === null ? "—" : `${value.toFixed(1)}%`,
      );
      text(
        card,
        ".telemetry-metric-status, .progress-ring__label, .telemetry-quality-status",
        value === null
          ? "No current data"
          : communication
            ? signal.label
            : "Remaining",
      );
      for (const node of card.querySelectorAll(
        "[data-metric-level], .battery-indicator__fill",
      )) {
        node.style.setProperty("--battery-level", `${value ?? 0}%`);
        node.style.setProperty("--battery-color", color);
      }
      for (const ring of card.querySelectorAll(
        ".progress-ring, .telemetry-quality-ring",
      )) {
        const arc = ring.classList.contains("progress-ring--arc");
        ring.style.setProperty(
          "--ring-progress",
          `${(value ?? 0) * (arc ? 0.75 : 1)}%`,
        );
        ring.style.setProperty("--ring-color", color);
        meter(ring, value, 100, label, "percent");
      }
      if (communication) {
        for (const node of card.querySelectorAll(
          "[data-metric-value], .telemetry-quality-status, .progress-ring__label",
        ))
          node.style.color = color;
      } else {
        const voltage = reading(snapshot, group, "voltageV");
        text(
          card,
          ".telemetry-metric-caption",
          voltage === null ? "Voltage unavailable" : `${voltage.toFixed(2)} V`,
        );
      }
    }
  }

  function orientation(root, snapshot) {
    for (const metric of ["roll", "pitch", "yaw"]) {
      const value = reading(snapshot, "orientation", `${metric}Deg`);
      for (const card of root.querySelectorAll(`[data-metric="${metric}"]`)) {
        text(
          card,
          "[data-metric-value]",
          value === null ? "—" : `${value.toFixed(1)}°`,
        );
        text(
          card,
          ".telemetry-metric-caption",
          value === null ? "No current data" : "Angle in degrees",
        );
        card
          .querySelector(".telemetry-mini-chart-line")
          ?.setAttribute("points", "");
      }
    }
  }

  function distances(root, snapshot) {
    for (const card of root.querySelectorAll("[data-distance-field]")) {
      const value = reading(
        snapshot,
        "distanceSensors",
        card.dataset.distanceField,
      );
      text(
        card,
        ".obstacle-distance",
        value === null ? "—" : `${value.toFixed(1)} cm`,
      );
      text(
        card,
        ".obstacle-gauge-status",
        value === null ? "No Data" : "Measured",
      );
      card.dataset.state = value === null ? "no-data" : "available";
      card.style.setProperty(
        "--obstacle-state-color",
        value === null ? missingColor : "#22b8f0",
      );
      const gauge = card.querySelector(".obstacle-gauge");
      const label = card
        .querySelector(".obstacle-reading-title")
        .textContent.trim();
      // Display scale only; this is not a sensor limit or a safety threshold.
      const maximum = Math.max(150, value ?? 0);
      gauge.style.setProperty(
        "--proximity-angle",
        `${((value ?? 0) / maximum) * 180}deg`,
      );
      meter(gauge, value, maximum, `${label} distance`, "centimeters");
    }
  }

  function position(snapshot) {
    const latitude = reading(snapshot, "gps", "latitude");
    const longitude = reading(snapshot, "gps", "longitude");
    const metadata = snapshot?.telemetry?.fieldMetadata?.gps;
    const a = metadata?.latitude;
    const b = metadata?.longitude;
    if (
      latitude === null ||
      longitude === null ||
      Math.abs(latitude) > 90 ||
      Math.abs(longitude) > 180 ||
      a?.sampleId == null ||
      a.sampleId !== b?.sampleId ||
      a.observedAt !== b.observedAt
    )
      return null;
    return { latitude, longitude };
  }

  function gps(root, snapshot) {
    const coordinates = position(snapshot);
    const altitude = reading(snapshot, "gps", "altitudeM");
    const satellites = reading(snapshot, "gps", "satelliteCount");
    const values = {
      latitude: coordinates
        ? `${Math.abs(coordinates.latitude).toFixed(6)}° ${coordinates.latitude < 0 ? "S" : "N"}`
        : "—",
      longitude: coordinates
        ? `${Math.abs(coordinates.longitude).toFixed(6)}° ${coordinates.longitude < 0 ? "W" : "E"}`
        : "—",
      altitudeM: altitude === null ? "—" : `${altitude.toFixed(1)} m`,
      satelliteCount:
        satellites === null || !Number.isInteger(satellites) || satellites < 0
          ? "—"
          : String(satellites),
    };
    for (const [field, value] of Object.entries(values))
      text(root, `[data-gps-field="${field}"]`, value);
    text(
      root,
      "[data-gps-status]",
      coordinates ? "Coordinates available" : "No current position",
    );
    for (const node of root.querySelectorAll("[data-gps-status]"))
      node.style.color = coordinates ? "#20d866" : missingColor;
    text(
      root,
      "[data-gps-map-message]",
      coordinates
        ? "Open current coordinates in Google Maps."
        : "A current position is required to open the map.",
    );
    for (const button of root.querySelectorAll("[data-gps-map-button]")) {
      button.disabled = !coordinates;
      if (boundButtons.has(button)) continue;
      boundButtons.add(button);
      button.addEventListener("click", () => {
        // Recheck age at click time, even if the display timer has not run yet.
        const current = position(snapshots.get(root));
        if (!current) {
          gps(root, snapshots.get(root));
          return;
        }
        const query = encodeURIComponent(
          `${current.latitude},${current.longitude}`,
        );
        global.open(
          `https://www.google.com/maps/search/?api=1&query=${query}`,
          "_blank",
          "noopener,noreferrer",
        );
      });
    }
  }
  function lastUpdate(root, snapshot) {
    const timestamp = Date.parse(snapshot?.telemetry?.receivedAt);

    for (const element of root.querySelectorAll(
      "[data-telemetry-last-update]",
    )) {
      if (!Number.isFinite(timestamp)) {
        element.textContent = "—";
        element.removeAttribute("datetime");
        element.removeAttribute("title");
        continue;
      }

      const date = new Date(timestamp);
      const seconds = Math.floor((Date.now() - timestamp) / 1000);

      let ageText;

      if (seconds < 0) {
        ageText = "Clock mismatch";
      } else if (seconds < 60) {
        ageText = `${seconds}s ago`;
      } else if (seconds < 3600) {
        ageText = `${Math.floor(seconds / 60)}m ago`;
      } else if (seconds < 86400) {
        ageText = `${Math.floor(seconds / 3600)}h ago`;
      } else {
        ageText = `${Math.floor(seconds / 86400)}d ago`;
      }

      const timeText = date.toLocaleTimeString("en-GB", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23",
      });

      element.textContent = `${timeText} (${ageText})`;
      element.setAttribute("datetime", date.toISOString());
      element.setAttribute(
        "title",
        `Sample received: ${date.toLocaleString("en-GB")}`,
      );
    }
  }
  function inferenceFrame(snapshot) {
    const engine = global.aegironReadings.getFreshTextReading(
      snapshot, "ai", "inferenceEngine", 100,
    );
    const processingTime = reading(snapshot, "ai", "processingTimeMs");
    const objects = reading(snapshot, "ai", "objectsDetected");
    const metadata = snapshot?.telemetry?.fieldMetadata?.ai;
    const fields = ["inferenceEngine", "processingTimeMs", "objectsDetected"];
    const frame = metadata?.inferenceEngine;
    if (
      engine === null || processingTime === null ||
      processingTime < 0 || processingTime > 9999999.999 ||
      !Number.isSafeInteger(objects) || objects < 0 || objects > 2147483647 ||
      !Number.isSafeInteger(frame?.sampleId) || frame.sampleId <= 0 ||
      fields.some((field) => {
        const value = metadata?.[field];
        return value?.sampleId !== frame.sampleId ||
          value?.observedAt !== frame.observedAt ||
          value?.receivedAt !== frame.receivedAt;
      })
    ) return null;
    return {
      inferenceEngine: engine,
      processingTimeMs: processingTime,
      objectsDetected: objects,
      observedAt: frame.observedAt,
    };
  }

  function runtimeValue(group, field, snapshot, frame) {
    if (group === "ai") {
      if (!frame) return null;
      if (field === "inferenceEngine") return frame.inferenceEngine;
      if (field === "processingTimeMs") return `${frame.processingTimeMs.toFixed(3)} ms`;
      if (field === "objectsDetected") return String(frame.objectsDetected);
    }
    if (group === "robotState" && field === "currentMode") {
      return global.aegironReadings.getFreshTextReading(
        snapshot, group, field, 50,
      );
    }
    if (group === "robotState" && field === "temperatureC") {
      const value = reading(snapshot, group, field);
      return value !== null && value >= -273.15 && value <= 9999.99
        ? `${value.toFixed(2)}°C`
        : null;
    }
    return null;
  }

  function runtime(root, snapshot, previousSnapshot) {
    const frame = inferenceFrame(snapshot);
    for (const node of root.querySelectorAll("[data-runtime-group]")) {
      const value = runtimeValue(
        node.dataset.runtimeGroup, node.dataset.runtimeField, snapshot, frame,
      );
      node.textContent = value ?? "No Data";
      node.dataset.available = String(value !== null);
      node.classList.toggle("robot-info-value-unavailable", value === null);
      if (value === null) node.setAttribute("title", "Current reading unavailable.");
      else node.removeAttribute("title");
    }

    const panel = root.querySelector("[data-inference-details]");
    if (!panel) return;
    const buttons = root.querySelectorAll("[data-inference-details-toggle]");
    // A cleared response or robot change must not retain the previous robot's panel.
    if (previousSnapshot && (
      previousSnapshot.robot?.id !== snapshot?.robot?.id ||
      (previousSnapshot.telemetry && !snapshot?.telemetry)
    )) {
      panel.hidden = true;
      buttons.forEach((button) => button.setAttribute("aria-expanded", "false"));
    }
    text(root, "[data-inference-message]", frame
      ? "Readings from the last completed frame."
      : "No current inference data");
    for (const node of panel.querySelectorAll("[data-inference-field]")) {
      node.textContent = runtimeValue("ai", node.dataset.inferenceField, snapshot, frame)
        ?? "No Data";
    }
    for (const node of panel.querySelectorAll("[data-inference-observed]")) {
      node.textContent = frame ? new Date(frame.observedAt).toLocaleString("en-GB") : "—";
      if (frame) node.setAttribute("datetime", frame.observedAt);
      else node.removeAttribute("datetime");
    }
    for (const button of buttons) {
      if (boundButtons.has(button)) continue;
      boundButtons.add(button);
      button.addEventListener("click", () => {
        // Check age at interaction time as well as on the display timer.
        runtime(root, snapshots.get(root));
        panel.hidden = !panel.hidden;
        button.setAttribute("aria-expanded", String(!panel.hidden));
      });
    }
  }
  function render(root, snapshot) {
    const previousSnapshot = snapshots.get(root);
    // Preserve selection/response transitions even when a page reuses its state object.
    snapshots.set(root, snapshot ? { ...snapshot } : snapshot);
    percentage(
      root,
      snapshot,
      "robot-battery",
      "robotBattery",
      "percentage",
      "Robot battery level",
    );
    percentage(
      root,
      snapshot,
      "controller-battery",
      "controllerBattery",
      "percentage",
      "Controller battery level",
    );
    percentage(
      root,
      snapshot,
      "communication-quality",
      "communication",
      "qualityPercentage",
      "Communication quality",
    );
    orientation(root, snapshot);
    distances(root, snapshot);
    gps(root, snapshot);
    lastUpdate(root, snapshot);
    runtime(root, snapshot, previousSnapshot);
  }

  global.aegironTelemetryWidgets = Object.freeze({ render });
})(window);
