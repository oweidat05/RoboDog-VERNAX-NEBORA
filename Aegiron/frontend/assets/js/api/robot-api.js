(function initializeRobotApi(global) {
  const API_REQUEST_TIMEOUT_MS = 8 * 1000;

  function normalizeDataError(error, fallbackMessage = "The request could not be completed.") {
    const message = typeof error === "string" ? error : error?.message;
    const status = Number.isInteger(error?.status) && error.status >= 400 && error.status <= 599
      ? error.status : null;
    const suppliedCode = error?.code;
    const code = typeof suppliedCode === "string" && /^[A-Z][A-Z0-9_]{0,63}$/.test(suppliedCode)
      ? suppliedCode
      : error?.name === "TimeoutError" ? "REQUEST_TIMEOUT"
      : error?.name === "AbortError" ? "REQUEST_ABORTED"
      : status !== null ? "HTTP_ERROR"
      : error?.name === "TypeError" ? "NETWORK_ERROR" : "REQUEST_ERROR";
    // Store snapshots contain data only: no stack, cause, response or request.
    return { message: typeof message === "string" && message.trim() ? message : fallbackMessage,
      status, code };
  }

  function createInvalidResponseError(message, code) {
    const error = new Error(message);

    error.name = "InvalidResponseError";
    error.code = code;
    return error;
  }

  function isResponseObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }

  function isNonemptyText(value) {
    return typeof value === "string" && value.trim().length > 0;
  }

  function isTimestamp(value) {
    return typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(value)
      && Number.isFinite(Date.parse(value));
  }

  function isNamedRecord(value) {
    return isResponseObject(value) && ["id", "code", "name"].every((key) => isNonemptyText(value[key]));
  }

  function isUniqueRecordList(values, validate) {
    return Array.isArray(values) && values.every(validate)
      && new Set(values.map((value) => value.id)).size === values.length;
  }

  function isTimeWindow(data) {
    return isTimestamp(data.windowStart) && isTimestamp(data.windowEnd)
      && Date.parse(data.windowEnd) > Date.parse(data.windowStart);
  }

  function isFreshness(value) {
    return isResponseObject(value) && isTimestamp(value.evaluatedAt)
      && Number.isSafeInteger(value.staleAfterMs) && value.staleAfterMs > 0;
  }

  // Messages may contain only some sensor groups. Missing readings and zero
  // remain valid; present groups and observations must be safe to render.
  function isTelemetryRecord(value) {
    if (!isResponseObject(value) || !Number.isSafeInteger(value.id) || value.id < 1
      || !isTimestamp(value.observedAt) || !isTimestamp(value.receivedAt)) return false;
    const groups = ["orientation", "robotBattery", "controllerBattery", "communication",
      "ai", "robotState", "gps", "distanceSensors"];
    for (const group of groups) {
      if (!Object.hasOwn(value, group)) continue;
      if (!isResponseObject(value[group])) return false;
      for (const [field, reading] of Object.entries(value[group])) {
        const text = (group === "ai" && field === "inferenceEngine")
          || (group === "robotState" && field === "currentMode");
        if (reading !== null && !(text ? isNonemptyText(reading) : Number.isFinite(reading))) return false;
      }
    }
    if (Object.hasOwn(value, "fieldMetadata")) {
      if (!isResponseObject(value.fieldMetadata)) return false;
      for (const fields of Object.values(value.fieldMetadata)) {
        if (!isResponseObject(fields)) return false;
        for (const metadata of Object.values(fields)) {
          if (metadata === null) continue;
          if (!isResponseObject(metadata) || !Number.isSafeInteger(metadata.sampleId) || metadata.sampleId < 1
            || !isTimestamp(metadata.observedAt) || !isTimestamp(metadata.receivedAt)
            || (Object.hasOwn(metadata, "isStale") && typeof metadata.isStale !== "boolean")) return false;
        }
      }
    }
    return true;
  }

  function getApiBaseUrl() {
    const host = global.location.hostname || "127.0.0.1";

    return `http://${host}:3000/api`;
  }

  async function requestJson(path, method = "GET", body) {
    const abortController = new global.AbortController();

    const timeoutId = global.setTimeout(() => {
      abortController.abort();
    }, API_REQUEST_TIMEOUT_MS);

    try {
      const response = await global.fetch(`${getApiBaseUrl()}${path}`, {
        method,
        credentials: "include",
        cache: "no-store",
        signal: abortController.signal,
        ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
      });

      if (response.status === 401) {
        global.location.href = "index.html";
        return null;
      }

      let data = null;

      try {
        data = await response.json();
      } catch (error) {
        if (error?.name === "AbortError") {
          throw error;
        }

        if (response.ok) {
          throw createInvalidResponseError(
            "The backend returned an invalid JSON response.",
            "INVALID_JSON_RESPONSE",
          );
        }
      }

      if (!response.ok) {
        const message = data?.error?.message;
        const error = new Error(
          typeof message === "string" && message.trim() ? message : `Request failed (${response.status}).`,
        );

        error.status = response.status;
        const code = data?.error?.code;
        if (typeof code === "string" && /^[A-Z][A-Z0-9_]{0,63}$/.test(code)) error.code = code;
        throw error;
      }

      if (!isResponseObject(data)) {
        throw createInvalidResponseError(
          "The backend returned an invalid JSON response.",
          "INVALID_JSON_RESPONSE",
        );
      }

      return data;
    } catch (error) {
      if (error?.name === "AbortError") {
        const timeoutError = new Error("The backend request timed out.");

        timeoutError.name = "TimeoutError";
        timeoutError.code = "REQUEST_TIMEOUT";
        throw timeoutError;
      }

      throw error;
    } finally {
      global.clearTimeout(timeoutId);
    }
  }

  function getJson(path) { return requestJson(path); }

  const MAX_SNAPSHOT_BYTES = 2 * 1024 * 1024;
  function isSnapshotMetadata(media) {
    return isResponseObject(media) && media.previewAvailable === true
      && typeof media.id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(media.id)
      && ["image/jpeg", "image/png"].includes(media.mimeType)
      && Number.isSafeInteger(media.byteSize) && media.byteSize > 0 && media.byteSize <= MAX_SNAPSHOT_BYTES
      && [media.widthPx, media.heightPx].every((value) => Number.isSafeInteger(value) && value > 0 && value <= 4096)
      && media.widthPx * media.heightPx <= 16_777_216;
  }
  function isBoundingBox(box) {
    return box === null || (isResponseObject(box)
      && Object.keys(box).length === 4 && Object.keys(box).every((key) => ["x", "y", "width", "height"].includes(key))
      && [box.x, box.y, box.width, box.height].every((value) => Number.isFinite(value) && value >= 0 && value <= 1)
      && box.width > 0 && box.height > 0 && box.x + box.width <= 1 && box.y + box.height <= 1);
  }
  async function getRobotAlertSnapshot(robotId, alertId, media, { signal } = {}) {
    if (!isSnapshotMetadata(media)) {
      throw createInvalidResponseError("Snapshot preview metadata is invalid or unavailable.", "INVALID_ALERT_SNAPSHOT_RESPONSE");
    }
    const abortController = new global.AbortController();
    let timedOut = false;
    const cancelRequest = () => abortController.abort();
    signal?.addEventListener("abort", cancelRequest, { once: true });
    if (signal?.aborted) cancelRequest();
    const timeoutId = global.setTimeout(() => {
      if (abortController.signal.aborted) return;
      timedOut = true; abortController.abort();
    }, API_REQUEST_TIMEOUT_MS);
    const checkActive = () => {
      if (abortController.signal.aborted) throw Object.assign(new Error("Snapshot request aborted."), { name: "AbortError" });
    };
    try {
      checkActive();
      const query = new URLSearchParams({ mediaId: media.id });
      const response = await global.fetch(`${getApiBaseUrl()}/robots/${encodeRobotId(robotId)}/alerts/${encodeRobotId(alertId)}/snapshot?${query}`, {
        method: "GET", credentials: "include", cache: "no-store", signal: abortController.signal,
      });
      checkActive();
      if (response.status === 401) { global.location.href = "index.html"; return null; }
      if (!response.ok) {
        let errorBody = null;
        try { errorBody = await response.json(); } catch (error) { if (error?.name === "AbortError") throw error; }
        checkActive();
        throw Object.assign(new Error(errorBody?.error?.message || `Snapshot request failed (${response.status}).`), { status: response.status });
      }
      const mimeType = response.headers.get("Content-Type")?.trim().toLowerCase();
      const contentLength = response.headers.get("Content-Length");
      if (mimeType !== media.mimeType || (contentLength !== null && (!/^\d+$/.test(contentLength) || Number(contentLength) !== media.byteSize))) {
        throw createInvalidResponseError("The snapshot response does not match its saved metadata.", "INVALID_ALERT_SNAPSHOT_RESPONSE");
      }
      let blob;
      if (response.body?.getReader) {
        const reader = response.body.getReader(), chunks = [];
        let receivedBytes = 0;
        try {
          while (true) {
            checkActive();
            const { value, done } = await reader.read();
            checkActive();
            if (done) break;
            receivedBytes += value.byteLength;
            if (receivedBytes > media.byteSize || receivedBytes > MAX_SNAPSHOT_BYTES) {
              void reader.cancel().catch(() => {});
              throw createInvalidResponseError("The snapshot exceeds its saved size.", "INVALID_ALERT_SNAPSHOT_RESPONSE");
            }
            chunks.push(value);
          }
        } finally { reader.releaseLock(); }
        blob = new global.Blob(chunks, { type: mimeType });
      } else {
        blob = await response.blob();
      }
      checkActive();
      if (blob.type !== media.mimeType || blob.size !== media.byteSize || blob.size > MAX_SNAPSHOT_BYTES) {
        throw createInvalidResponseError("The snapshot does not match its saved type or size.", "INVALID_ALERT_SNAPSHOT_RESPONSE");
      }
      return blob;
    } catch (error) {
      if (error?.name === "AbortError") {
        if (timedOut) throw Object.assign(new Error("The snapshot request timed out."), { name: "TimeoutError", code: "REQUEST_TIMEOUT" });
        throw Object.assign(new Error("The snapshot request was cancelled."), { name: "AbortError", code: "REQUEST_ABORTED" });
      }
      throw error;
    } finally {
      global.clearTimeout(timeoutId); signal?.removeEventListener("abort", cancelRequest);
      abortController.abort();
    }
  }

  async function getRobots({ throwOnUnauthorized = false } = {}) {
    const data = await getJson("/robots");

    if (data === null) {
      if (throwOnUnauthorized) {
        throw Object.assign(new Error("Authentication required."), { status: 401, code: "UNAUTHORIZED" });
      }
      return [];
    }

    if (!isUniqueRecordList(data.robots, isNamedRecord)) {
      throw createInvalidResponseError(
        "The backend returned an invalid robots response.",
        "INVALID_ROBOTS_RESPONSE",
      );
    }

    return data.robots;
  }
  function encodeRobotId(robotId) {
    if (typeof robotId !== "string" || robotId.trim().length === 0) {
      throw new Error("Robot ID is required.");
    }

    return encodeURIComponent(robotId.trim());
  }
  async function getRobotSystemStatus(robotId) {
    const encodedRobotId = encodeRobotId(robotId);

    const data = await getJson(`/robots/${encodedRobotId}/system-status`);

    if (data === null) {
      return null;
    }

    if (
      !isNamedRecord(data.robot) || data.robot.id !== robotId.trim() ||
      !isFreshness(data.freshness) ||
      !isUniqueRecordList(data.subsystems, (subsystem) => isNamedRecord(subsystem)
        && typeof subsystem.isCritical === "boolean" && typeof subsystem.description === "string"
        && ["online", "degraded", "offline", "no-data"].includes(subsystem.status)
        && ["checkedAt", "lastHeartbeatAt"].every((key) => subsystem[key] === null || isTimestamp(subsystem[key]))
        && ["latencyMs", "uptimeSeconds"].every((key) => subsystem[key] === null
          || (Number.isFinite(subsystem[key]) && subsystem[key] >= 0))) ||
      !isUniqueRecordList(data.events, (event) => isResponseObject(event)
        && isNonemptyText(event.id) && isNonemptyText(event.title)
        && ["recovery", "degraded", "offline", "no-data"].includes(event.type)
        && (event.description === null || typeof event.description === "string")
        && isTimestamp(event.occurredAt) && isResponseObject(event.subsystem)
        && isNonemptyText(event.subsystem.code) && isNonemptyText(event.subsystem.name))
    ) {
      throw createInvalidResponseError(
        "The backend returned an invalid system status response.",
        "INVALID_SYSTEM_STATUS_RESPONSE",
      );
    }

    return data;
  }
  async function getRobotSlamMap(robotId) {
    const data = await getJson(`/robots/${encodeRobotId(robotId)}/slam/maps/latest`);
    if (data === null) return null;

    const uuid = (value) => typeof value === "string"
      && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
    const date = (value) => typeof value === "string" && value.length <= 40
      && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
      && Number.isFinite(Date.parse(value));
    const pose = (value) => isResponseObject(value)
      && [value.xM, value.yM].every((coordinate) => Number.isFinite(coordinate) && Math.abs(coordinate) <= 1e9)
      && Number.isFinite(value.yawRad) && Math.abs(value.yawRad) <= Math.PI;
    const cells = (value, count) => {
      if (!Array.isArray(value) || value.length !== count) return false;
      for (let index = 0; index < count; index++) {
        if (!Number.isInteger(value[index]) || value[index] < -1 || value[index] > 100) return false;
      }
      return true;
    };
    const map = data.map;
    const validMap = map === null || (isResponseObject(map)
      && uuid(map.id) && uuid(map.robotId) && map.robotId === robotId.trim()
      && map.source === "slam-laptop"
      && typeof map.messageId === "string" && /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(map.messageId)
      && typeof map.frameId === "string" && /^[A-Za-z0-9_/-]{1,100}$/.test(map.frameId)
      && date(map.observedAt) && date(map.receivedAt)
      && [map.width, map.height].every((size) => Number.isInteger(size) && size >= 1 && size <= 1024)
      && map.width * map.height <= 262144
      && Number.isFinite(map.resolutionM) && map.resolutionM > 0 && map.resolutionM <= 1000
      && pose(map.origin) && (map.robotPose === null || pose(map.robotPose))
      && typeof map.isStale === "boolean"
      && cells(map.cells, map.width * map.height));
    if (!Object.hasOwn(data, "map") || !isResponseObject(data.freshness)
      || !date(data.freshness.evaluatedAt) || data.freshness.staleAfterMs !== 60000 || !validMap) {
      throw createInvalidResponseError("The backend returned an invalid SLAM map response.", "INVALID_SLAM_MAP_RESPONSE");
    }
    return data;
  }
  async function getRobotHeartbeatHistory(robotId) {
    const encodedRobotId = encodeRobotId(robotId);

    const data = await getJson(
      `/robots/${encodedRobotId}/system-status/heartbeat`,
    );

    if (data === null) {
      return null;
    }

    if (
      !isTimeWindow(data) || !isNamedRecord(data.robot) || data.robot.id !== robotId.trim() ||
      !Number.isSafeInteger(data.bucketCount) || data.bucketCount < 1 || data.bucketCount > 1000 ||
      !Number.isSafeInteger(data.bucketDurationMs) || data.bucketDurationMs < 1 ||
      Date.parse(data.windowEnd) - Date.parse(data.windowStart) !== data.bucketCount * data.bucketDurationMs ||
      !isUniqueRecordList(data.subsystems, (subsystem) => isNamedRecord(subsystem)
        && Array.isArray(subsystem.states) && subsystem.states.length === data.bucketCount
        && subsystem.states.every((state) => ["online", "degraded", "offline", "no-data"].includes(state)))
    ) {
      throw createInvalidResponseError(
        "The backend returned an invalid heartbeat response.",
        "INVALID_HEARTBEAT_RESPONSE",
      );
    }

    return data;
  }
  async function getLatestRobotTelemetry(robotId) {
    const encodedRobotId = encodeRobotId(robotId);

    const data = await getJson(`/robots/${encodedRobotId}/telemetry/latest`);

    if (data === null) {
      return null;
    }

    if (
      !Object.hasOwn(data, "telemetry") ||
      (data.telemetry !== null && !isTelemetryRecord(data.telemetry)) ||
      (Object.hasOwn(data, "freshness") && !isFreshness(data.freshness))
    ) {
      throw createInvalidResponseError(
        "The backend returned an invalid telemetry response.",
        "INVALID_TELEMETRY_RESPONSE",
      );
    }

    return data;
  }
  async function getRobotTelemetryHistory(robotId, range = "1h", rate = "1") {
    const encodedRobotId = encodeRobotId(robotId);
    const query = new URLSearchParams({ range, rate });

    const data = await getJson(
      `/robots/${encodedRobotId}/telemetry/history?${query}`,
    );

    if (data === null) {
      return null;
    }

    if (
      !Array.isArray(data.samples) || !data.samples.every(isTelemetryRecord) ||
      !isTimeWindow(data) || data.range !== range ||
      !Number.isFinite(data.effectiveBucketSeconds) ||
      data.effectiveBucketSeconds <= 0
    ) {
      throw createInvalidResponseError(
        "The backend returned an invalid telemetry history response.",
        "INVALID_TELEMETRY_HISTORY_RESPONSE",
      );
    }

    return data;
  }
  async function getRobotTelemetrySamples(
    robotId,
    range = "1h",
    page = 1,
    pageSize = 50,
    snapshot = null,
  ) {
    const encodedRobotId = encodeRobotId(robotId);

    const query = new URLSearchParams({
      range,
      page: String(page),
      pageSize: String(pageSize),
    });

    if (snapshot !== null) {
      query.set("snapshot", snapshot);
    }

    const data = await getJson(
      `/robots/${encodedRobotId}/telemetry/samples?${query}`,
    );

    if (data === null) {
      return null;
    }

    if (
      !isUniqueRecordList(data.samples, isTelemetryRecord) ||
      !Number.isInteger(data.page) ||
      data.page < 1 ||
      !Number.isInteger(data.pageSize) ||
      data.pageSize < 1 ||
      !Number.isInteger(data.totalCount) ||
      data.totalCount < 0 ||
      !Number.isInteger(data.totalPages) ||
      data.totalPages < 0 ||
      typeof data.snapshot !== "string" ||
      data.snapshot.length === 0 ||
      !isTimeWindow(data) || data.range !== range ||
      data.page !== Number(page) || data.pageSize !== Number(pageSize) ||
      data.totalPages !== Math.ceil(data.totalCount / data.pageSize) ||
      data.samples.length !== Math.max(0, Math.min(data.pageSize, data.totalCount - (data.page - 1) * data.pageSize)) ||
      (snapshot !== null && data.snapshot !== snapshot)
    ) {
      throw createInvalidResponseError(
        "The backend returned an invalid telemetry samples response.",
        "INVALID_TELEMETRY_SAMPLES_RESPONSE",
      );
    }

    return data;
  }
  async function getRobotCameras(robotId) {
    const encodedRobotId = encodeRobotId(robotId);

    const data = await getJson(`/robots/${encodedRobotId}/cameras`);
    if (data === null) {
      return null;
    }

    if (
      !Array.isArray(data.cameras) ||
      data.cameras.some((camera) =>
        !isResponseObject(camera) ||
        ["id", "code", "name"].some((field) =>
          typeof camera[field] !== "string" || camera[field].trim().length === 0
        )
      ) ||
      new Set(data.cameras.map((camera) => camera.id)).size !== data.cameras.length
    ) {
      throw createInvalidResponseError(
        "The backend returned an invalid cameras response.",
        "INVALID_CAMERAS_RESPONSE",
      );
    }

    return data.cameras;
  }
  function getCameraStreamUrl(robotId, cameraId) {
    return `${getApiBaseUrl()}/robots/${encodeRobotId(robotId)}/cameras/${encodeRobotId(cameraId)}/stream`;
  }
  async function getRobotAlerts(robotId, options = {}) {
    const page = options.page ?? 1, pageSize = options.pageSize ?? 20;
    const query = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    for (const field of ["status", "confidence", "search", "range"]) {
      if (options[field]) query.set(field, options[field]);
    }
    const data = await getJson(`/robots/${encodeRobotId(robotId)}/alerts?${query}`);
    if (data === null) return null;
    const statuses = ["pending", "under-review", "verified", "false-positive"];
    const string = (value) => typeof value === "string" && value.trim().length > 0;
    const date = (value) => typeof value === "string" && Number.isFinite(Date.parse(value));
    const count = (value) => Number.isSafeInteger(value) && value >= 0;
    if (data.robotId !== robotId || !date(data.evaluatedAt) || !isResponseObject(data.summary)
      || !["total", ...statuses].every((key) => count(data.summary[key]))
      || statuses.reduce((sum, key) => sum + data.summary[key], 0) !== data.summary.total
      || data.page !== page || data.pageSize !== pageSize || !count(data.totalCount)
      || data.totalCount > data.summary.total || data.totalPages !== Math.ceil(data.totalCount / pageSize)
      || !Array.isArray(data.alerts) || data.alerts.length !== Math.max(0, Math.min(pageSize, data.totalCount - (page - 1) * pageSize))
      || new Set(data.alerts.map((alert) => alert?.id)).size !== data.alerts.length
      || data.alerts.some((alert) => !isResponseObject(alert) || !string(alert.id) || !string(alert.publicId)
        || !statuses.includes(alert.status) || !["critical", "warning", "caution"].includes(alert.severity)
        || !date(alert.createdAt) || !isResponseObject(alert.detection)
        || !string(alert.detection.objectType) || !date(alert.detection.detectedAt)
        || !Number.isFinite(alert.detection.confidence) || alert.detection.confidence < 0 || alert.detection.confidence > 1
        || !isResponseObject(alert.detection.camera) || !string(alert.detection.camera.code) || !string(alert.detection.camera.name))) {
      throw createInvalidResponseError("The backend returned an invalid alerts response.", "INVALID_ALERTS_RESPONSE");
    }
    return data;
  }
  async function getRobotAlert(robotId, alertId) {
    const data = await getJson(`/robots/${encodeRobotId(robotId)}/alerts/${encodeRobotId(alertId)}`);
    if (data === null) return null;
    const string = (value) => typeof value === "string" && value.trim().length > 0;
    const date = (value) => typeof value === "string" && Number.isFinite(Date.parse(value));
    const within = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;
    const alert = data.alert, detection = alert?.detection, gps = detection?.gps;
    const review = alert?.latestReview, media = alert?.media;
    if (data.robot?.id !== robotId || !string(data.robot?.code) || !string(data.robot?.name)
      || alert?.id !== alertId || !string(alert?.publicId) || !date(alert?.createdAt)
      || !["pending", "under-review", "verified", "false-positive"].includes(alert?.status)
      || !["critical", "warning", "caution"].includes(alert?.severity)
      || !string(detection?.id) || !string(detection?.publicId) || !string(detection?.objectType)
      || !isBoundingBox(detection?.boundingBox) || (detection?.boundingBox !== null && media === null)
      || !within(detection?.confidence, 0, 1) || !date(detection?.detectedAt) || !date(detection?.receivedAt)
      || !["id", "code", "name"].every((key) => string(detection?.camera?.[key]))
      || !string(detection?.model?.name) || !string(detection?.model?.version)
      || (gps !== null && (!within(gps?.latitude, -90, 90) || !within(gps?.longitude, -180, 180)
        || !date(gps?.observedAt) || (gps?.altitudeM !== null && !Number.isFinite(gps?.altitudeM))))
      || (review !== null && (!string(review?.id) || !string(review?.reviewerId) || !string(review?.reviewer) || !date(review?.startedAt)
        || ![null, "verified", "false-positive"].includes(review?.decision)
        || (review?.notes !== null && typeof review?.notes !== "string")
        || (review?.completedAt !== null && !date(review?.completedAt))))
      || (media !== null && (!string(media?.id) || !string(media?.mimeType) || !date(media?.capturedAt)
        || !Number.isSafeInteger(media?.byteSize) || media.byteSize < 0
        || ![media.widthPx, media.heightPx].every((value) => value === null || (Number.isSafeInteger(value) && value > 0))
        || typeof media.previewAvailable !== "boolean" || (media.previewAvailable && !isSnapshotMetadata(media))))
      || !Array.isArray(alert?.tags) || alert.tags.some((tag) => !string(tag?.key) || !string(tag?.name))) {
      throw createInvalidResponseError("The backend returned invalid alert details.", "INVALID_ALERT_DETAIL_RESPONSE");
    }
    return data;
  }
  function validateReviewResponse(data, alertId, reviewId, decision, starting, notes) {
    const string = (value) => typeof value === "string" && value.trim().length > 0;
    const date = (value) => typeof value === "string" && Number.isFinite(Date.parse(value));
    const alert = data?.alert, review = data?.review;
    if (alert?.id !== alertId || review?.alertId !== alertId
      || !string(review?.id) || (reviewId !== undefined && review.id !== reviewId)
      || !string(review?.reviewerId) || !string(review?.reviewer) || !date(review?.startedAt)
      || (review?.notes !== null && (typeof review?.notes !== "string" || review.notes.length > 500))
      || ![null, "verified", "false-positive"].includes(review?.decision)
      || (review?.decision === null ? review.completedAt !== null || alert.status !== "under-review"
        : !date(review?.completedAt) || alert.status !== review.decision)
      || (decision !== undefined && review?.decision !== decision)
      || (!starting && review?.decision !== (decision ?? null))
      || (!starting && review?.notes !== (notes === "" ? null : notes))
      || (starting && (typeof data?.wasCreated !== "boolean" || review?.decision !== null))) {
      throw createInvalidResponseError("The backend returned an invalid review response.", "INVALID_ALERT_REVIEW_RESPONSE");
    }
    return data;
  }
  async function startRobotAlertReview(robotId, alertId) {
    const data = await requestJson(`/robots/${encodeRobotId(robotId)}/alerts/${encodeRobotId(alertId)}/reviews`, "POST", {});
    return data === null ? null : validateReviewResponse(data, alertId, undefined, undefined, true);
  }
  async function updateRobotAlertReview(robotId, alertId, reviewId, notes, decision) {
    if (typeof notes !== "string" || notes.length > 500 || (decision !== undefined && !["verified", "false-positive"].includes(decision))) {
      throw new Error("Invalid review notes or decision.");
    }
    const body = { notes, ...(decision === undefined ? {} : { decision }) };
    const data = await requestJson(`/robots/${encodeRobotId(robotId)}/alerts/${encodeRobotId(alertId)}/reviews/${encodeRobotId(reviewId)}`, "PATCH", body);
    return data === null ? null : validateReviewResponse(data, alertId, reviewId, decision, false, notes);
  }
  global.aegironRobotApi = Object.freeze({
    normalizeDataError,
    getRobotAlertSnapshot,
    startRobotAlertReview,
    updateRobotAlertReview,
    getRobotAlert,
    getRobotAlerts,
    getCameraStreamUrl,
    getRobots,
    getRobotSystemStatus,
    getRobotSlamMap,
    getRobotHeartbeatHistory,
    getLatestRobotTelemetry,
    getRobotTelemetryHistory,
    getRobotTelemetrySamples,
    getRobotCameras,
  });
})(window);
