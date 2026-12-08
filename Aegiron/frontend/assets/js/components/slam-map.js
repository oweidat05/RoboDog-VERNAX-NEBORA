(function initializeSlamMap(global) {
  if (global.aegironSlamMap) return;

  const panels = new Set();
  const drawings = new WeakMap();
  let unsubscribe = null;
  let displayTimer = null;

  function isFresh(map, now = Date.now(), staleAfterMs = 60_000) {
    if (!map || map.isStale !== false || !Number.isFinite(now)
      || !Number.isFinite(staleAfterMs) || staleAfterMs <= 0) return false;
    const observedAt = Date.parse(map.observedAt);
    const receivedAt = Date.parse(map.receivedAt);
    return Number.isFinite(observedAt) && Number.isFinite(receivedAt)
      && now - Math.min(observedAt, receivedAt) < staleAfterMs;
  }
  function getPoseInGrid(map) {
    if (!map?.robotPose) return null;
    const deltaX = map.robotPose.xM - map.origin.xM;
    const deltaY = map.robotPose.yM - map.origin.yM;
    // Invert the origin's rotation before converting local meters to grid cells.
    const cosine = Math.cos(map.origin.yawRad), sine = Math.sin(map.origin.yawRad);
    const xCells = (cosine * deltaX + sine * deltaY) / map.resolutionM;
    const yCells = (-sine * deltaX + cosine * deltaY) / map.resolutionM;
    if (xCells < 0 || yCells < 0 || xCells >= map.width || yCells >= map.height) return null;
    return { xCells, yCells, yawRad: map.robotPose.yawRad - map.origin.yawRad };
  }
  function createPixels(map) {
    if (!map || ![map.width, map.height].every((size) => Number.isInteger(size) && size >= 1 && size <= 1024)
      || map.width * map.height > 262144 || !Array.isArray(map.cells) || map.cells.length !== map.width * map.height) {
      throw new Error("The SLAM map grid is invalid or too large to display.");
    }
    const pixels = new Uint8ClampedArray(map.width * map.height * 4);
    for (let y = 0; y < map.height; y++) {
      for (let x = 0; x < map.width; x++) {
        const cell = map.cells[y * map.width + x];
        if (!Number.isInteger(cell) || cell < -1 || cell > 100) throw new Error("The SLAM map contains an invalid occupancy cell.");
        // Source rows begin at bottom left; canvas rows begin at top left.
        const output = ((map.height - 1 - y) * map.width + x) * 4;
        const gray = Math.round(240 - cell * 2.23);
        pixels[output] = cell === -1 ? 102 : gray;
        pixels[output + 1] = cell === -1 ? 131 : gray + 3;
        pixels[output + 2] = cell === -1 ? 153 : gray + 5;
        pixels[output + 3] = 255;
      }
    }
    return pixels;
  }
  function draw(panel, map, fresh) {
    const canvas = panel.querySelector("[data-slam-map-canvas]");
    const previous = drawings.get(panel);
    if (previous?.map === map && previous.fresh === fresh) return;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This browser cannot display the SLAM map.");
    const scale = Math.max(1, Math.floor(Math.min(512 / map.width, 512 / map.height)));
    const grid = global.document.createElement("canvas");
    grid.width = map.width;
    grid.height = map.height;
    const gridContext = grid.getContext("2d");
    if (!gridContext) throw new Error("This browser cannot display the SLAM map.");
    const image = gridContext.createImageData(map.width, map.height);
    image.data.set(createPixels(map));
    gridContext.putImageData(image, 0, 0);
    canvas.width = map.width * scale;
    canvas.height = map.height * scale;
    context.imageSmoothingEnabled = false;
    context.drawImage(grid, 0, 0, canvas.width, canvas.height);
    const pose = fresh ? getPoseInGrid(map) : null;
    if (pose) {
      const x = pose.xCells * scale, y = (map.height - pose.yCells) * scale;
      // Canvas Y points down, so local counterclockwise heading uses a negative sine.
      const size = Math.min(10, Math.max(4, Math.min(canvas.width, canvas.height) / 20));
      context.beginPath();
      context.arc(x, y, size * .55, 0, Math.PI * 2);
      context.fillStyle = "#00d5a2";
      context.fill();
      context.lineWidth = 2;
      context.strokeStyle = "#07332b";
      context.stroke();
      const headingX = Math.cos(pose.yawRad), headingY = -Math.sin(pose.yawRad);
      const tipX = x + headingX * size * 1.8, tipY = y + headingY * size * 1.8;
      context.beginPath();
      context.moveTo(x, y);
      context.lineTo(tipX, tipY);
      context.strokeStyle = "#00d5a2";
      context.lineWidth = 3;
      context.stroke();
      context.beginPath();
      context.moveTo(tipX, tipY);
      context.lineTo(tipX - headingX * size * .6 + headingY * size * .4, tipY - headingY * size * .6 - headingX * size * .4);
      context.lineTo(tipX - headingX * size * .6 - headingY * size * .4, tipY - headingY * size * .6 + headingX * size * .4);
      context.closePath();
      context.fill();
    }
    drawings.set(panel, { map, fresh });
  }
  function text(panel, selector, value) {
    const element = panel.querySelector(selector);
    if (element) element.textContent = value;
  }
  function timestamp(panel, selector, value) {
    const element = panel.querySelector(selector);
    if (!element) return;
    element.textContent = value ?? "—";
    if (value) element.setAttribute("datetime", value);
    else element.removeAttribute("datetime");
  }
  function coordinates(value) {
    return `x ${value.xM} m, y ${value.yM} m, yaw ${value.yawRad} rad`;
  }
  function render(panel, snapshot, now = Date.now()) {
    const map = snapshot.response?.map ?? null;
    const fresh = isFresh(map, now, snapshot.response?.freshness?.staleAfterMs);
    const canvas = panel.querySelector("[data-slam-map-canvas]");
    const message = panel.querySelector("[data-slam-map-message]");
    const error = panel.querySelector("[data-slam-map-error]");
    const refresh = panel.querySelector("[data-slam-map-refresh]");
    const pose = map ? getPoseInGrid(map) : null;
    panel.dataset.mapState = map ? fresh ? "fresh" : "saved" : snapshot.error ? "error" : "empty";
    text(panel, "[data-slam-map-state]", map ? fresh ? "FRESH" : "SAVED MAP" : snapshot.isLoading ? "Loading…" : snapshot.error ? "Unavailable" : "No Data");
    canvas.hidden = !map;
    message.hidden = Boolean(map);
    message.textContent = snapshot.error ? "SLAM map unavailable. Retry to load the latest saved map."
      : snapshot.isLoading ? "Loading SLAM map…"
      : !snapshot.robot ? "No SLAM map available. Select a robot to view its saved map."
      : snapshot.hasLoaded ? "No SLAM map available for this robot."
      : "Waiting for map data from the SLAM laptop.";
    error.hidden = !snapshot.error;
    error.textContent = snapshot.error?.message ?? "";
    refresh.disabled = !snapshot.robot || snapshot.isLoading || snapshot.accessBlocked;
    refresh.textContent = snapshot.isLoading ? "Loading…" : snapshot.error ? "Retry map" : "Refresh map";
    timestamp(panel, "[data-slam-map-observed]", map?.observedAt);
    timestamp(panel, "[data-slam-map-received]", map?.receivedAt);
    text(panel, "[data-slam-map-grid]", map ? `${map.width} × ${map.height} cells` : "—");
    text(panel, "[data-slam-map-resolution]", map ? `${map.resolutionM} m / cell` : "—");
    text(panel, "[data-slam-map-frame]", map?.frameId ?? "—");
    text(panel, "[data-slam-map-origin]", map ? coordinates(map.origin) : "—");
    text(panel, "[data-slam-map-pose]", !map ? "—" : !fresh ? "Hidden — map is saved"
      : !map.robotPose ? "Not supplied" : !pose ? "Outside saved map" : coordinates(map.robotPose));
    text(panel, "[data-slam-map-note]", !map ? "Waiting for map data from the SLAM laptop."
      : !fresh ? "Saved map: at least one timestamp is older than 60 seconds, or the server marked it stale. The robot pose is hidden."
      : !map.robotPose ? "The SLAM laptop did not supply a robot pose."
      : !pose ? "The reported pose lies outside this map. Its marker is hidden."
      : "Pose and occupancy come from the same local SLAM frame.");
    if (map) {
      canvas.setAttribute("aria-label", `${fresh ? "Fresh" : "Saved"} SLAM occupancy map, ${map.width} by ${map.height} cells, ${map.resolutionM} meters per cell, frame ${map.frameId}. ${fresh && pose ? "Robot pose shown." : "Robot pose hidden."}`);
      try { draw(panel, map, fresh); }
      catch (displayError) {
        canvas.hidden = true;
        message.hidden = false;
        message.textContent = displayError.message;
      }
    } else {
      drawings.delete(panel);
      canvas.width = 1;
      canvas.height = 1;
      canvas.setAttribute("aria-label", "No SLAM map available");
    }
  }
  function renderAll() {
    const snapshot = global.aegironSlamMapData.getSnapshot();
    for (const panel of panels) render(panel, snapshot);
  }
  function connect() {
    for (const panel of global.document.querySelectorAll("[data-slam-map-panel]")) {
      if (panels.has(panel)) continue;
      panels.add(panel);
      panel.querySelector("[data-slam-map-refresh]").addEventListener("click", () => {
        void global.aegironSlamMapData.refresh();
      });
    }
    if (panels.size === 0 || unsubscribe) return;
    const data = global.aegironSlamMapData;
    unsubscribe = data.subscribe(renderAll);
    displayTimer = global.setInterval(renderAll, 1000);
    renderAll();
    data.start();
  }
  function stop() {
    global.aegironSlamMapData?.stop();
    unsubscribe?.();
    unsubscribe = null;
    global.clearInterval(displayTimer);
    displayTimer = null;
  }
  global.aegironSlamMap = Object.freeze({ isFresh, getPoseInGrid, createPixels, render });
  if (global.document) {
    connect();
    global.document.addEventListener("component:loaded", (event) => {
      if (event.detail?.name === "slam-map") connect();
    });
    global.addEventListener("pagehide", stop);
    global.addEventListener("pageshow", connect);
  }
})(window);
