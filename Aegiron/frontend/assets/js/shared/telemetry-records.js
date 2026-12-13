(function initializeTelemetryRecords(global) {
  // One column schema keeps historical table precision and CSV field order explicit.
  const columns = [
    ["sample_id", "id"], ["observed_at_utc", "observedAt"], ["received_at_utc", "receivedAt"],
    ["roll_deg", "orientation", "rollDeg"], ["pitch_deg", "orientation", "pitchDeg"], ["yaw_deg", "orientation", "yawDeg"],
    ["robot_battery_percentage", "robotBattery", "percentage"], ["robot_battery_voltage_v", "robotBattery", "voltageV"],
    ["controller_battery_percentage", "controllerBattery", "percentage"], ["controller_battery_voltage_v", "controllerBattery", "voltageV"],
    ["communication_quality_percentage", "communication", "qualityPercentage"], ["ai_inference_load_percentage", "ai", "inferenceLoadPercentage"],
    ["latitude", "gps", "latitude"], ["longitude", "gps", "longitude"], ["altitude_m", "gps", "altitudeM"], ["satellite_count", "gps", "satelliteCount"],
    ["distance_front_cm", "distanceSensors", "frontCm"], ["distance_left_cm", "distanceSensors", "leftCm"],
    ["distance_right_cm", "distanceSensors", "rightCm"], ["distance_rear_cm", "distanceSensors", "rearCm"],
    ["robot_current_mode", "robotState", "currentMode"], ["robot_temperature_c", "robotState", "temperatureC"],
    ["ai_inference_engine", "ai", "inferenceEngine"], ["ai_processing_time_ms", "ai", "processingTimeMs"], ["ai_objects_detected", "ai", "objectsDetected"],
  ];
  const tableColumns = ["roll_deg", "pitch_deg", "yaw_deg", "robot_battery_percentage", "controller_battery_percentage",
    "communication_quality_percentage", "ai_inference_load_percentage", "latitude", "longitude", "altitude_m",
    "robot_current_mode", "robot_temperature_c", "ai_inference_engine", "ai_processing_time_ms", "ai_objects_detected"]
    .map((key) => columns.find(([name]) => key === name));
  const textColumns = new Set(["robot_current_mode", "ai_inference_engine"]);
  const coordinateColumns = new Set(["latitude", "longitude"]);
  const valueOf = (sample, [, group, field]) => field ? sample[group]?.[field] : sample[group];

  function escapeCsvValue(value) {
    if (value === null || value === undefined) return "";
    let text = String(value);
    // Retain existing spreadsheet text protection and numeric measurements.
    if (typeof value === "string" && /^[\s\u0000-\u001f\u007f]*[=+\-@]/.test(text)) text = "'" + text;
    return `"${text.replaceAll('"', '""')}"`;
  }
  function buildTelemetryCsv(samples, includeHeader = true) {
    const rows = samples.map((sample) => columns.map((column) => valueOf(sample, column)));
    return (includeHeader ? [columns.map(([name]) => name), ...rows] : rows)
      .map((row) => row.map(escapeCsvValue).join(",")).join("\r\n");
  }
  function createTelemetryTableRow(sample) {
    const row = document.createElement("tr"), timestampCell = document.createElement("td");
    const timestamp = Date.parse(sample.observedAt);
    if (Number.isFinite(timestamp)) {
      const time = document.createElement("time"), date = new Date(timestamp);
      time.dateTime = date.toISOString();
      time.textContent = date.toLocaleString("en-GB", { year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
      time.title = date.toISOString(); timestampCell.append(time);
    } else timestampCell.textContent = "—";
    row.append(timestampCell);
    for (const column of tableColumns) {
      const cell = document.createElement("td"), value = valueOf(sample, column);
      cell.textContent = textColumns.has(column[0])
        ? typeof value === "string" && value.trim() ? value : "—"
        : Number.isFinite(value) ? value.toLocaleString("en-US", { useGrouping: false,
          maximumFractionDigits: coordinateColumns.has(column[0]) ? 6 : 3 }) : "—";
      row.append(cell);
    }
    return row;
  }
  global.aegironTelemetryRecords = Object.freeze({ escapeCsvValue, buildTelemetryCsv, createTelemetryTableRow });
})(window);
