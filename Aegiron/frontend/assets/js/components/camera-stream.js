(function initializeCameraStream(global) {
  const MAX_FRAME = 4 * 1024 * 1024;
  const encode = (value) => new TextEncoder().encode(value);
  function indexOf(bytes, pattern) {
    outer: for (let i = 0; i <= bytes.length - pattern.length; i++) {
      for (let j = 0; j < pattern.length; j++) if (bytes[i + j] !== pattern[j]) continue outer;
      return i;
    }
    return -1;
  }
  function createParser(contentType) {
    const match = /boundary\s*=\s*(?:"([^"\r\n]+)"|([^;\s]+))/i.exec(contentType);
    if (!/^multipart\/x-mixed-replace\s*;/i.test(contentType) || !match) throw Error("Unsupported camera stream");
    const boundary = match[1] || match[2];
    if (!boundary.length || boundary.length > 70) throw Error("Invalid stream boundary");
    const marker = encode(`--${boundary}`), headerEnd = encode("\r\n\r\n");
    const nextPart = encode(`\r\n--${boundary}`);
    let buffer = new Uint8Array(), phase = "boundary", length = null;
    return {
      push(chunk) {
        if (buffer.length + chunk.length > MAX_FRAME + 8192) throw Error("Camera frame is too large");
        const joined = new Uint8Array(buffer.length + chunk.length);
        joined.set(buffer); joined.set(chunk, buffer.length); buffer = joined;
        const frames = [];
        while (true) {
          if (phase === "boundary") {
            const start = indexOf(buffer, marker);
            if (start < 0) {
              // A shared stream may be joined midway through an existing JPEG.
              buffer = buffer.slice(-marker.length);
              break;
            }
            if (buffer.length < start + marker.length + 2) break;
            const end = start + marker.length;
            if (buffer[end] === 45 && buffer[end + 1] === 45) { buffer = new Uint8Array(); break; }
            if (buffer[end] !== 13 || buffer[end + 1] !== 10) throw Error("Invalid multipart delimiter");
            buffer = buffer.slice(end + 2); phase = "headers";
          }
          if (phase === "headers") {
            const end = indexOf(buffer, headerEnd);
            if (end < 0) { if (buffer.length > 8192) throw Error("Invalid frame headers"); break; }
            const headers = new TextDecoder().decode(buffer.slice(0, end));
            if (!/^content-type:\s*image\/jpeg\s*$/im.test(headers)) throw Error("Expected JPEG frame");
            const size = /^content-length:\s*([^\r\n]+)$/im.exec(headers);
            length = size ? Number(size[1]) : null;
            if (size && (!/^\d+$/.test(size[1].trim()) || !Number.isSafeInteger(length) || length < 4 || length > MAX_FRAME)) throw Error("Invalid frame size");
            buffer = buffer.slice(end + 4); phase = "body";
          }
          if (phase === "body") {
            const end = length ?? indexOf(buffer, nextPart);
            if (end < 0 || buffer.length < end) break;
            if (end < 4 || end > MAX_FRAME || buffer[0] !== 255 || buffer[1] !== 216 ||
              buffer[end - 2] !== 255 || buffer[end - 1] !== 217) throw Error("Invalid JPEG frame");
            frames.push(buffer.slice(0, end)); buffer = buffer.slice(end); phase = "boundary";
          }
        }
        return frames;
      },
    };
  }

  function create(panel) {
    const media = panel.querySelector("[data-camera-stream]");
    if (!media) return null;
    const stage = panel.querySelector(".camera-feed-stage");
    const message = panel.querySelector(".camera-feed-empty");
    const announcement = panel.querySelector("[data-camera-stream-status]");
    const label = panel.querySelector(".camera-live-label");
    const resolution = panel.querySelector('[data-camera-meta="resolution"]');
    const fps = panel.querySelector('[data-camera-meta="frame-rate"]');
    const timestamp = panel.querySelector("[data-camera-frame-time]");
    const capture = panel.querySelector("[data-camera-capture]");
    const toggle = document.querySelector("[data-stream-toggle]");
    const toggleLabel = document.querySelector("[data-stream-toggle-label]");
    let selected = null, enabled = true, userStopped = false, generation = 0;
    let controller = null, retryTimer = null, watchdog = null, imageUrl = null, failures = 0;

    function state(value, text) {
      stage.dataset.streamState = value;
      panel.dataset.streamState = value;
      message.textContent = text;
      const statusText = value === "active" ? "Camera stream is live." : text;
      if (announcement && announcement.textContent !== statusText) announcement.textContent = statusText;
      if (label) label.textContent = value === "active" ? "LIVE" : value === "waiting" ? "CONNECTING" : "NO LIVE FEED";
      if (capture) capture.disabled = value !== "active";
      if (toggle) {
        toggle.disabled = !selected;
        toggle.dataset.streamState = enabled ? "active" : "stopped";
        toggleLabel.textContent = enabled ? "Stop Stream" : "Start Stream";
      }
      if (value !== "active") {
        media.hidden = true;
        media.removeAttribute("src");
        if (imageUrl) { URL.revokeObjectURL(imageUrl); imageUrl = null; }
        if (resolution) resolution.textContent = "—";
        if (fps) fps.textContent = "— FPS";
        if (timestamp) { timestamp.textContent = "No frame received"; timestamp.removeAttribute("datetime"); }
      }
    }
    function cancel() {
      generation++;
      controller?.abort(); controller = null;
      global.clearTimeout(retryTimer); global.clearTimeout(watchdog);
    }
    async function displayFrame(bytes, signal, current) {
      const url = URL.createObjectURL(new Blob([bytes], { type: "image/jpeg" }));
      try {
        const image = await new Promise((resolve, reject) => {
          const probe = new global.Image();
          const finish = (error) => {
            signal.removeEventListener("abort", aborted);
            probe.onload = null; probe.onerror = null;
            if (error) { probe.src = ""; reject(error); } else resolve(probe);
          };
          const aborted = () => finish(new Error("Frame cancelled"));
          probe.onload = () => finish(); probe.onerror = () => finish(new Error("Invalid image"));
          signal.addEventListener("abort", aborted, { once: true });
          if (signal.aborted) aborted(); else probe.src = url;
        });
        if (!current() || signal.aborted) { URL.revokeObjectURL(url); return false; }
        const oldUrl = imageUrl;
        media.src = url; imageUrl = url; media.hidden = false;
        if (oldUrl) URL.revokeObjectURL(oldUrl);
        if (resolution) resolution.textContent = `${image.naturalWidth} × ${image.naturalHeight}`;
        if (timestamp) {
          const now = new Date(); timestamp.dateTime = now.toISOString();
          timestamp.textContent = now.toLocaleTimeString();
        }
        if (stage.dataset.streamState !== "active") state("active", "");
        return true;
      } catch (error) { URL.revokeObjectURL(url); throw error; }
    }
    async function connect() {
      if (!selected || !enabled) return;
      const version = ++generation;
      const current = () => version === generation;
      const abort = new global.AbortController(); controller = abort;
      let reader;
      const arm = () => {
        global.clearTimeout(watchdog);
        watchdog = global.setTimeout(() => abort.abort(), 12_000);
      };
      state("waiting", "Connecting to camera…"); arm();
      try {
        const response = await global.fetch(global.aegironRobotApi.getCameraStreamUrl(selected.robotId, selected.cameraId), {
          credentials: "include", cache: "no-store", signal: abort.signal,
        });
        if (!current()) { await response.body?.cancel(); return; }
        if (!response.ok) {
          const body = await response.json().catch(() => null);
          const error = new Error("Camera stream unavailable");
          error.status = response.status; error.code = body?.error?.code;
          throw error;
        }
        const parser = createParser(response.headers.get("content-type") || "");
        reader = response.body.getReader();
        let count = 0, since = Date.now();
        while (current() && enabled) {
          const result = await reader.read();
          if (result.done) throw Error("Camera stream ended");
          const frames = parser.push(result.value);
          if (frames.length && await displayFrame(frames[frames.length - 1], abort.signal, current)) {
            arm(); failures = 0; count++;
            const elapsed = Date.now() - since;
            if (elapsed >= 1000) {
              if (fps) fps.textContent = `${(count * 1000 / elapsed).toFixed(1)} FPS shown`;
              count = 0; since = Date.now();
            }
          }
        }
      } catch (error) {
        if (!current()) return;
        const terminal = [401, 403, 404].includes(error.status)
          || ["CAMERA_STREAM_NOT_CONFIGURED", "CAMERA_STREAM_CONFIGURATION"].includes(error.code);
        const text = error.code === "CAMERA_STREAM_NOT_CONFIGURED" ? "No stream configured for this camera"
          : error.status === 401 ? "Sign in to view the stream"
          : error.status === 403 ? "Camera access denied"
          : error.status === 404 ? "Camera no longer available; reload cameras"
          : terminal ? "Camera stream configuration unavailable"
          : "Camera disconnected. Reconnecting…";
        if (terminal) enabled = false;
        state("unavailable", text);
        if (error.status === 401) global.location.href = "index.html";
        if (!terminal && enabled) {
          retryTimer = global.setTimeout(() => { void connect(); }, Math.min(15_000, 1000 * 2 ** Math.min(failures++, 4)));
        }
      } finally {
        abort.abort();
        await reader?.cancel().catch(() => {});
        if (current()) global.clearTimeout(watchdog);
      }
    }
    function select(robotId, cameraId) {
      const key = robotId && cameraId ? `${robotId}/${cameraId}` : null;
      if (key === selected?.key || (!key && !selected)) return;
      cancel(); selected = key ? { key, robotId, cameraId } : null; failures = 0;
      enabled = !userStopped;
      if (selected && enabled) void connect();
      else state("stopped", selected ? "Stream stopped" : "No camera selected");
    }
    toggle?.addEventListener("click", () => {
      enabled = !enabled; userStopped = !enabled; cancel();
      if (enabled) void connect();
      else state("stopped", "Stream stopped");
    });
    global.addEventListener("pagehide", () => { cancel(); state("stopped", "Stream stopped"); });
    global.addEventListener("pageshow", (event) => { if (event.persisted && enabled) void connect(); });
    state("stopped", "No camera selected");
    return { select };
  }
  global.aegironCameraStream = Object.freeze({ create, createParser });
})(window);
