(function initializeAuthRequest(global) {
  const TIMEOUT_MS = 8000;

  async function requestJson(url, options = {}) {
    const { signal, ...requestOptions } = options;
    const method = (requestOptions.method || "GET").toUpperCase();
    const isWrite = !["GET", "HEAD"].includes(method);
    const controller = new global.AbortController();
    let cancellationError;
    let rejectCancellation;
    const cancelled = new Promise((_resolve, reject) => { rejectCancellation = reject; });
    function cancel(timedOut = false) {
      if (controller.signal.aborted) return;
      cancellationError = Object.assign(new Error(timedOut
        ? "The request timed out." : "The request was canceled."), {
        name: timedOut ? "TimeoutError" : "AbortError",
        code: timedOut ? "REQUEST_TIMEOUT" : "REQUEST_ABORTED",
        outcomeUnknown: isWrite,
      });
      controller.abort();
      rejectCancellation(cancellationError);
    }
    const onAbort = () => cancel();
    signal?.addEventListener("abort", onAbort, { once: true });
    global.addEventListener?.("pagehide", onAbort, { once: true });
    const timeout = global.setTimeout(() => cancel(true), TIMEOUT_MS);
    if (signal?.aborted) cancel();
    const checkActive = () => { if (cancellationError) throw cancellationError; };
    try {
      // Race the complete read too: cancellation must not depend on a fetch or
      // body reader honoring AbortSignal, and must never cause a write retry.
      return await Promise.race([cancelled, (async () => {
        checkActive();
        const response = await global.fetch(url, {
          credentials: "include", cache: "no-store", ...requestOptions,
          signal: controller.signal,
        });
        checkActive();
        let data;
        try {
          data = await response.json();
        } catch (_error) {
          checkActive();
          if (response.ok) {
            throw Object.assign(new Error("The server returned invalid JSON."), {
              code: "INVALID_JSON_RESPONSE", outcomeUnknown: isWrite,
            });
          }
          data = {};
        }
        checkActive();
        if (!data || typeof data !== "object" || Array.isArray(data)) {
          if (response.ok) {
            throw Object.assign(new Error("The server returned an invalid response."), {
              code: "INVALID_JSON_RESPONSE", outcomeUnknown: isWrite,
            });
          }
          data = {};
        }
        return { response, data };
      })()]);
    } catch (error) {
      if (cancellationError) throw cancellationError;
      if (error?.code === "INVALID_JSON_RESPONSE") throw error;
      throw Object.assign(new Error("The server request could not be confirmed."), {
        name: "NetworkError", code: "NETWORK_ERROR", outcomeUnknown: isWrite,
      });
    } finally {
      global.clearTimeout(timeout);
      signal?.removeEventListener("abort", onAbort);
      global.removeEventListener?.("pagehide", onAbort);
    }
  }

  function errorMessage(data, fallback) {
    const message = data?.error?.message;
    return typeof message === "string" && message.trim() ? message : fallback;
  }

  global.aegironAuthRequest = Object.freeze({ requestJson, errorMessage });
})(window);
