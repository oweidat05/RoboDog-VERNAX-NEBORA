// One ESP connection per configured camera, shared by authenticated viewers.
export function createCameraStreamRelay({ fetcher = fetch, idleMs = 15_000,
  viewerLifetimeMs = 60_000, drainMs = 5_000, maxQueuedBytes = 1024 * 1024 } = {}) {
  const sources = new Map();
  function sendFailure(response) {
    if (response.destroyed || response.writableEnded) return;
    if (response.headersSent) response.destroy();
    else response.status(502).json({ error: {
      code: "CAMERA_STREAM_UNAVAILABLE", message: "Camera stream is unavailable.",
    } });
  }
  function addViewer(source, response) {
    let drainTimer;
    let queuedChunks = [];
    let queuedBytes = 0;
    const viewer = { response, send, detach };

    function stopSending() {
      if (!source.viewers.delete(viewer)) return;
      clearTimeout(lifetime);
      queuedChunks = [];
      queuedBytes = 0;
      if (source.viewers.size === 0) {
        if (sources.get(source.key) === source) sources.delete(source.key);
        source.abort.abort();
      }
    }

    function detach() {
      stopSending();
      clearTimeout(drainTimer);
      response.off("drain", resume);
      response.off("close", detach);
    }

    function disconnect() {
      detach();
      if (!response.destroyed) response.destroy();
    }

    function resume() {
      clearTimeout(drainTimer);
      drainTimer = undefined;
      if (queuedBytes === 0) return;
      const chunk = queuedChunks.length === 1 ? queuedChunks[0] : Buffer.concat(queuedChunks, queuedBytes);
      queuedChunks = [];
      queuedBytes = 0;
      send(chunk);
    }

    function send(chunk) {
      if (response.destroyed || response.writableEnded) {
        detach();
        return;
      }
      if (drainTimer !== undefined) {
        if (queuedBytes + chunk.byteLength > maxQueuedBytes) {
          disconnect();
          return;
        }
        if (chunk.byteLength > 0) {
          queuedChunks.push(chunk);
          queuedBytes += chunk.byteLength;
        }
        return;
      }
      try {
        if (response.write(chunk) || !source.viewers.has(viewer)) return;
      } catch {
        disconnect();
        return;
      }
      // write() accepted this chunk. Only later bytes wait for this viewer's drain.
      drainTimer = setTimeout(disconnect, drainMs);
      response.once("drain", resume);
    }

    source.viewers.add(viewer);
    // A new HTTP request periodically rechecks the existing authentication guards.
    const lifetime = setTimeout(() => {
      stopSending();
      // Keep the drain deadline for bytes already accepted by the response.
      response.end();
    }, viewerLifetimeMs);
    response.once("close", detach);
  }
  function setHeaders(response, contentType) {
    response.status(200);
    response.set({ "Content-Type": contentType, "Cache-Control": "no-store",
      "X-Accel-Buffering": "no" });
    response.flushHeaders();
  }
  async function run(source) {
    let idleTimer;
    let reader;
    const arm = () => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => source.abort.abort(), idleMs);
    };
    try {
      arm();
      const upstream = await fetcher(source.url, {
        signal: source.abort.signal, redirect: "error",
        headers: { Accept: "multipart/x-mixed-replace" },
      });
      const contentType = upstream.headers.get("content-type") || "";
      const boundary = /boundary\s*=\s*(?:"([^"\r\n]+)"|([^;\s]+))/i.exec(contentType);
      if (upstream.status !== 200 || !upstream.body ||
        !/^multipart\/x-mixed-replace\s*;/i.test(contentType) ||
        !boundary || (boundary[1] || boundary[2]).length > 70) {
        await upstream.body?.cancel();
        throw Error("Unsupported stream");
      }
      reader = upstream.body.getReader();
      source.abort.signal.throwIfAborted();
      source.contentType = contentType;
      for (const { response } of source.viewers) setHeaders(response, contentType);
      while (!source.abort.signal.aborted) {
        const { done, value } = await reader.read();
        if (done || source.abort.signal.aborted) throw Error("Stream ended");
        arm();
        for (const viewer of source.viewers) viewer.send(value);
      }
    } catch {
      for (const viewer of source.viewers) {
        viewer.detach();
        sendFailure(viewer.response);
      }
    } finally {
      clearTimeout(idleTimer);
      source.abort.abort();
      if (sources.get(source.key) === source) sources.delete(source.key);
      await reader?.cancel().catch(() => {});
    }
  }
  function attach({ cameraId, url }, response) {
    if (response.destroyed || response.writableEnded) return;
    const key = `${cameraId}:${url}`;
    let source = sources.get(key);
    const isNew = !source;
    if (!source) {
      source = { key, url, abort: new AbortController(), viewers: new Set(), contentType: null };
      sources.set(key, source);
    }
    addViewer(source, response);
    if (source.contentType) setHeaders(response, source.contentType);
    if (isNew) void run(source);
  }
  return { attach };
}

export const cameraStreamRelay = createCameraStreamRelay();
