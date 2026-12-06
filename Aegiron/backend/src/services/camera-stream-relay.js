// One ESP connection per configured camera, shared by authenticated viewers.
export function createCameraStreamRelay({ fetcher = fetch, idleMs = 15_000,
  viewerLifetimeMs = 60_000, drainMs = 5_000 } = {}) {
  const sources = new Map();
  function sendFailure(response) {
    if (response.destroyed || response.writableEnded) return;
    if (response.headersSent) response.destroy();
    else response.status(502).json({ error: {
      code: "CAMERA_STREAM_UNAVAILABLE", message: "Camera stream is unavailable.",
    } });
  }
  function write(response, chunk) {
    if (response.destroyed || response.writableEnded || response.write(chunk)) return Promise.resolve();
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        response.off("drain", done); response.off("close", done);
        resolve();
      };
      const timer = setTimeout(() => { response.destroy(); done(); }, drainMs);
      response.once("drain", done); response.once("close", done);
    });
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
      source.contentType = contentType;
      for (const response of source.viewers) setHeaders(response, contentType);
      reader = upstream.body.getReader();
      while (!source.abort.signal.aborted) {
        const { done, value } = await reader.read();
        if (done) throw Error("Stream ended");
        arm();
        await Promise.all([...source.viewers].map((response) => write(response, value)));
      }
    } catch {
      for (const response of [...source.viewers]) sendFailure(response);
    } finally {
      clearTimeout(idleTimer);
      source.abort.abort();
      await reader?.cancel().catch(() => {});
      if (sources.get(source.key) === source) sources.delete(source.key);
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
    source.viewers.add(response);
    // A new HTTP request periodically rechecks the existing authentication guards.
    const lifetime = setTimeout(() => response.end(), viewerLifetimeMs);
    response.once("close", () => {
      clearTimeout(lifetime);
      source.viewers.delete(response);
      if (source.viewers.size === 0) {
        source.abort.abort();
        if (sources.get(key) === source) sources.delete(key);
      }
    });
    if (source.contentType) setHeaders(response, source.contentType);
    if (isNew) void run(source);
  }
  return { attach };
}

export const cameraStreamRelay = createCameraStreamRelay();
