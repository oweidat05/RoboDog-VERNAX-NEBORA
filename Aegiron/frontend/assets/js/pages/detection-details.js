(function initializeDetectionDetails(global) {
  const params = new URLSearchParams(global.location.search);
  const robotId = params.get("robotId")?.toLowerCase(), alertId = params.get("alertId")?.toLowerCase();
  const uuid = (value) => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
  const validLink = uuid(robotId) && uuid(alertId) && params.getAll("robotId").length === 1 && params.getAll("alertId").length === 1;
  const data = global.aegironRobotData, { labels, time } = global.aegironAlertWidgets;
  const message = document.querySelector("[data-detail-message]");
  const refresh = document.querySelector("[data-detail-refresh]");
  const map = document.querySelector("[data-detail-map]");
  const meter = document.querySelector("[data-detail-meter]");
  const summary = document.querySelector("[data-detail-summary]");
  const snapshotFrame = document.querySelector("[data-snapshot-frame]");
  const snapshotImage = document.querySelector("[data-snapshot-image]");
  const snapshotBox = document.querySelector("[data-snapshot-box]");
  const snapshotLabel = document.querySelector("[data-snapshot-label]");
  const snapshotCaption = document.querySelector("[data-snapshot-caption]");
  const snapshotMessage = document.querySelector('[data-detail="media-message"]');
  const reviewStatus = document.querySelector("[data-review-status]");
  const reviewNotice = document.querySelector("[data-review-notice]");
  const startReview = document.querySelector("[data-review-start]");
  const reviewEditor = document.querySelector("[data-review-editor]");
  const notesInput = document.querySelector("[data-review-input]");
  const notesCount = document.querySelector("[data-review-count]");
  const notesLabel = document.querySelector("[data-review-label]");
  const notesHelp = document.querySelector("[data-review-help]");
  const saveNotes = document.querySelector("[data-review-save]");
  const verifyAlert = document.querySelector("[data-review-verify]");
  const falsePositive = document.querySelector("[data-review-false]");
  let generation = 0, stopped = false, authorized = false, blocked = false;
  let selectionApplied = false, eligible = false, loading = false;
  let currentUser = null, details = null, writing = false;
  let snapshotGeneration = 0, snapshotKey = null, snapshotUrl = null, snapshotRequest = null;
  let draft = { reviewId: null, text: "", baseline: "", dirty: false };
  function clearSnapshot() {
    snapshotGeneration++; snapshotKey = null;
    snapshotRequest?.abort(); snapshotRequest = null;
    snapshotImage.onload = null; snapshotImage.onerror = null;
    snapshotImage.removeAttribute("src"); snapshotImage.alt = "";
    snapshotFrame.hidden = true; snapshotBox.hidden = true;
    snapshotBox.removeAttribute("aria-label"); snapshotLabel.textContent = "";
    snapshotCaption.textContent = ""; snapshotMessage.hidden = false;
    if (snapshotUrl !== null) { global.URL.revokeObjectURL(snapshotUrl); snapshotUrl = null; }
  }
  async function showSnapshot(result) {
    const media = result.alert.media, detection = result.alert.detection;
    const key = media?.previewAvailable ? JSON.stringify([media, detection.boundingBox, detection.objectType, detection.confidence]) : null;
    if (key === snapshotKey) return;
    clearSnapshot();
    if (!key) return;
    snapshotKey = key;
    const token = snapshotGeneration;
    const controller = new global.AbortController(); snapshotRequest = controller;
    const current = () => token === snapshotGeneration && snapshotKey === key && !stopped && authorized && eligible && !blocked;
    const fail = () => {
      if (!current()) return;
      clearSnapshot();
      field("media-message", "Snapshot preview could not be loaded. Use Refresh details to retry.");
    };
    field("media-message", "Loading saved snapshot…");
    try {
      const blob = await global.aegironRobotApi.getRobotAlertSnapshot(robotId, alertId, media, { signal: controller.signal });
      if (!current()) return;
      if (blob === null) throw Object.assign(new Error("Authentication required"), { status: 401 });
      const url = global.URL.createObjectURL(blob); snapshotUrl = url;
      snapshotImage.onload = () => {
        if (!current() || snapshotUrl !== url) return;
        if (snapshotImage.naturalWidth !== media.widthPx || snapshotImage.naturalHeight !== media.heightPx) { fail(); return; }
        snapshotImage.onload = null;
        snapshotFrame.style.setProperty("aspect-ratio", `${media.widthPx} / ${media.heightPx}`);
        snapshotFrame.hidden = false; snapshotMessage.hidden = true;
        const box = detection.boundingBox;
        if (box) {
          for (const [name, value] of Object.entries({ left: box.x, top: box.y, width: box.width, height: box.height })) {
            snapshotBox.style.setProperty(name, `${value * 100}%`);
          }
          snapshotLabel.textContent = `${detection.objectType} · ${(detection.confidence * 100).toFixed(1)}%`;
          snapshotBox.setAttribute("aria-label", `Recorded object bounds: ${detection.objectType}`);
          snapshotBox.hidden = false;
        }
        snapshotCaption.textContent = box ? "Saved detection snapshot with the model's recorded object bounds."
          : "Saved detection snapshot. No object bounds were recorded.";
      };
      snapshotImage.onerror = fail;
      snapshotImage.alt = `Saved detection snapshot: ${detection.objectType}`;
      snapshotImage.src = url;
    } catch (error) {
      if (!current()) return;
      if ([401, 403].includes(error.status)) {
        blocked = true; generation++; loading = false; writing = false; refresh.disabled = true;
        forgetDraft(); clear("Access unavailable. Please sign in with an authorized account.");
      } else fail();
    } finally {
      if (snapshotRequest === controller) snapshotRequest = null;
    }
  }
  function canReview() {
    return authorized && typeof currentUser?.id === "string" && currentUser.id.length > 0
      && ["root", "admin"].includes(String(currentUser?.role).toLowerCase());
  }
  function ownsReview() {
    return details?.alert.status === "under-review" && details.alert.latestReview?.reviewerId === currentUser?.id;
  }
  function renderReview() {
    const available = details && eligible && authorized && !blocked && !stopped;
    const editable = available && canReview() && ownsReview();
    const retainedDraft = available && draft.dirty && draft.reviewId === details.alert.latestReview?.id;
    startReview.hidden = !available || !canReview() || details.alert.status !== "pending";
    startReview.disabled = !available || !canReview() || loading || writing;
    reviewEditor.hidden = !editable && !retainedDraft;
    notesInput.value = draft.text; notesCount.textContent = `${draft.text.length} / 500`;
    notesLabel.textContent = editable ? "Review notes" : "Unsaved draft (not submitted)";
    notesHelp.textContent = editable ? "Save notes while reviewing, or complete the review with a decision. A completed review cannot be reopened."
      : "These unsaved notes were kept for reference. You can copy them; the saved review above is unchanged.";
    const disabled = !editable || loading || writing || draft.text.length > 500;
    notesInput.disabled = !available || loading || writing;
    notesInput.readOnly = !editable;
    saveNotes.hidden = !editable; verifyAlert.hidden = !editable; falsePositive.hidden = !editable;
    saveNotes.disabled = disabled; verifyAlert.disabled = disabled; falsePositive.disabled = disabled;
    if (!available) reviewStatus.textContent = "Load this alert to see available review actions.";
    else if (["verified", "false-positive"].includes(details.alert.status)) {
      reviewStatus.textContent = "This review is complete. The saved decision and notes cannot be changed.";
    } else if (!canReview()) reviewStatus.textContent = "Read-only access. An administrator can review this alert.";
    else if (details.alert.status === "pending") reviewStatus.textContent = "Start a review to record your notes and decision.";
    else if (editable) reviewStatus.textContent = "You are reviewing this alert. Your notes are saved only when you submit them.";
    else reviewStatus.textContent = details.alert.latestReview
      ? `This alert is being reviewed by ${details.alert.latestReview.reviewer}. Only that reviewer can save notes or a decision.`
      : "The current review is unavailable. Refresh details before continuing.";
  }
  function forgetDraft() { draft = { reviewId: null, text: "", baseline: "", dirty: false }; reviewNotice.textContent = ""; }
  function field(name, value) {
    for (const element of document.querySelectorAll(`[data-detail="${name}"]`)) {
      element.textContent = value; element.title = String(value);
      if (name === "status") element.dataset.reviewStatus = "";
    }
  }
  function clear(text) {
    details = null;
    clearSnapshot();
    for (const element of document.querySelectorAll("[data-detail]")) {
      element.textContent = "—"; element.title = ""; element.dataset.reviewStatus = "";
    }
    map.hidden = true; map.removeAttribute("href");
    meter.style.setProperty("--confidence-value", "0%");
    meter.removeAttribute("role"); meter.removeAttribute("aria-valuenow");
    summary.dataset.severity = "none";
    field("media-message", "No snapshot loaded"); message.textContent = text;
    renderReview();
  }
  function render(result) {
    details = result;
    const alert = result.alert, detection = alert.detection, gps = detection.gps;
    if (draft.reviewId !== alert.latestReview?.id || !draft.dirty) {
      draft = { reviewId: alert.latestReview?.id ?? null, text: alert.latestReview?.notes ?? "", baseline: alert.latestReview?.notes ?? "", dirty: false };
    } else if (alert.status !== "under-review" || draft.baseline !== (alert.latestReview?.notes ?? "")) {
      reviewNotice.textContent = "The saved review changed while you had unsaved notes. Your draft was kept; check the saved notes and status before submitting it.";
    }
    const values = {
      "alert-id": alert.publicId, "record-id": detection.publicId,
      "created-at": time(alert.createdAt), "detected-at": time(detection.detectedAt), "received-at": time(detection.receivedAt),
      object: detection.objectType, confidence: `${(detection.confidence * 100).toFixed(1)}%`,
      model: detection.model.name, version: detection.model.version,
      camera: `${detection.camera.code} — ${detection.camera.name}`, robot: `${result.robot.code} — ${result.robot.name}`,
      status: labels[alert.status], severity: alert.severity,
      gps: gps ? `${gps.latitude.toFixed(6)}, ${gps.longitude.toFixed(6)}` : "Not recorded",
      "gps-at": gps ? time(gps.observedAt) : "Not recorded",
      altitude: gps?.altitudeM != null ? `${gps.altitudeM} m` : "Not recorded",
      "media-message": alert.media ? alert.media.previewAvailable ? "Loading saved snapshot…" : "A media record exists; preview is unavailable." : "No snapshot attached to this detection",
      "media-info": alert.media ? `${alert.media.mimeType} · ${alert.media.byteSize} bytes · Captured ${time(alert.media.capturedAt)}` : "No recorded media",
      "review-info": alert.latestReview ? `${alert.latestReview.reviewer} · Started ${time(alert.latestReview.startedAt)} · ${alert.latestReview.decision ? labels[alert.latestReview.decision] : "In progress"}${alert.latestReview.completedAt ? ` · Completed ${time(alert.latestReview.completedAt)}` : ""}` : "No review recorded",
      "review-notes": alert.latestReview?.notes || "No notes recorded",
      tags: alert.tags.length ? `Tags: ${alert.tags.map((tag) => tag.name).join(", ")}` : "No tags assigned",
    };
    for (const [key, value] of Object.entries(values)) field(key, value);
    for (const element of document.querySelectorAll('[data-detail="status"]')) {
      element.dataset.reviewStatus = alert.status === "pending" ? "unverified" : alert.status;
    }
    summary.dataset.severity = alert.severity;
    meter.style.setProperty("--confidence-value", `${detection.confidence * 100}%`);
    meter.setAttribute("role", "meter"); meter.setAttribute("aria-label", "Model confidence");
    meter.setAttribute("aria-valuemin", "0"); meter.setAttribute("aria-valuemax", "100");
    meter.setAttribute("aria-valuenow", String(detection.confidence * 100));
    if (gps) {
      map.href = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${gps.latitude},${gps.longitude}`)}`;
      map.hidden = false;
    }
    message.textContent = "Saved alert details. Times use your local time zone. Use Refresh details to check for updates.";
    void showSnapshot(result);
    renderReview();
  }
  async function load() {
    if (!eligible || !authorized || blocked || stopped || loading) return;
    if (writing) return;
    const token = ++generation; loading = true; refresh.disabled = true; clear("Loading alert details…");
    try {
      const result = await global.aegironRobotApi.getRobotAlert(robotId, alertId);
      if (token !== generation || stopped) return;
      if (result === null) throw Object.assign(new Error("Authentication required"), { status: 401 });
      render(result);
    } catch (error) {
      if (token !== generation || stopped) return;
      blocked = [401, 403].includes(error.status);
      if (blocked) forgetDraft();
      clear(error.status === 404 ? "Alert not found for this robot. Return to Alerts and select an available record."
        : error.status === 400 ? "Invalid alert link. Open this page from Alerts."
        : blocked ? "Access unavailable. Please sign in with an authorized account."
        : "Unable to load alert details. Check the connection and try Refresh details.");
    } finally {
      if (token === generation) { loading = false; refresh.disabled = !eligible || blocked || stopped; renderReview(); }
    }
  }
  async function writeReview(decision, starting = false) {
    if (!eligible || !authorized || blocked || stopped || loading || writing || !details || !canReview()) return;
    if (starting ? details.alert.status !== "pending" : !ownsReview()) return;
    if (!starting && draft.text.length > 500) {
      reviewNotice.textContent = "Review notes must contain 500 characters or fewer."; return;
    }
    const token = ++generation, reviewId = details.alert.latestReview?.id;
    writing = true; refresh.disabled = true;
    reviewNotice.textContent = starting ? "Starting review…" : decision ? "Saving review decision…" : "Saving review notes…";
    renderReview();
    try {
      const result = starting
        ? await global.aegironRobotApi.startRobotAlertReview(robotId, alertId)
        : await global.aegironRobotApi.updateRobotAlertReview(robotId, alertId, reviewId, draft.text, decision);
      if (token !== generation || stopped) return;
      if (result === null) throw Object.assign(new Error("Authentication required"), { status: 401 });
      if (result.review.reviewerId !== currentUser.id) throw new Error("The review response belongs to a different user.");
      details.alert.status = result.alert.status; details.alert.latestReview = result.review;
      draft = { reviewId: result.review.id, text: result.review.notes ?? "", baseline: result.review.notes ?? "", dirty: false };
      render(details);
      reviewNotice.textContent = starting ? "Review started." : decision ? "Review decision saved." : "Review notes saved.";
      try { void Promise.resolve(global.aegironAlertData?.refresh()).catch(() => {}); } catch (_) { /* Details remain usable if another widget fails. */ }
      try {
        const saved = await global.aegironRobotApi.getRobotAlert(robotId, alertId);
        if (token !== generation || stopped) return;
        if (saved === null) throw Object.assign(new Error("Authentication required"), { status: 401 });
        render(saved);
      } catch (error) {
        if (token !== generation || stopped) return;
        if ([401, 403].includes(error.status)) throw error;
        reviewNotice.textContent += " The write was confirmed, but the latest details could not be refreshed. Use Refresh details.";
      }
    } catch (error) {
      if (token !== generation || stopped) return;
      blocked = [401, 403].includes(error.status);
      if (blocked) {
        forgetDraft(); clear("Access unavailable. Please sign in with an authorized account.");
      } else if (error.status === 409) {
        reviewNotice.textContent = "The review changed or belongs to another reviewer. Reloading the saved details…";
        try {
          const latest = await global.aegironRobotApi.getRobotAlert(robotId, alertId);
          if (token !== generation || stopped) return;
          if (latest === null) throw Object.assign(new Error("Authentication required"), { status: 401 });
          render(latest);
          reviewNotice.textContent = "The review changed or belongs to another reviewer. Latest saved details loaded. Any unsaved notes for your open review were kept; check the saved status before trying again.";
          try { void Promise.resolve(global.aegironAlertData?.refresh()).catch(() => {}); } catch (_) { /* Nonessential widget refresh. */ }
        } catch (reloadError) {
          if (token !== generation || stopped) return;
          blocked = [401, 403].includes(reloadError.status);
          if (blocked) forgetDraft();
          clear(blocked ? "Access unavailable. Please sign in with an authorized account."
            : "Review conflict. Use Refresh details to load the current state before continuing.");
        }
      } else {
        reviewNotice.textContent = "The save could not be confirmed. Your notes were kept. Refresh details to check whether it was saved, or retry the same action.";
      }
    } finally {
      if (token === generation) { writing = false; refresh.disabled = !eligible || blocked || stopped; renderReview(); }
    }
  }
  function update(snapshot) {
    if (!authorized || stopped || !validLink || blocked) return;
    if (!selectionApplied && snapshot.robots?.some((robot) => robot.id === robotId)) {
      selectionApplied = true;
      if (snapshot.robot?.id !== robotId) { data.selectRobot(robotId); return; }
    }
    const nextEligible = snapshot.robot?.id === robotId;
    if (!nextEligible) {
      if (eligible || loading || writing) { generation++; loading = false; writing = false; forgetDraft(); }
      eligible = false; refresh.disabled = true;
      clear(snapshot.isLoading && !snapshot.hasLoaded ? "Loading robot information…"
        : "This alert's robot is unavailable or is no longer selected. Open a record from Alerts.");
      return;
    }
    if (!eligible) { eligible = true; void load(); }
  }
  refresh.addEventListener("click", () => { void load(); });
  startReview.addEventListener("click", () => { void writeReview(undefined, true); });
  saveNotes.addEventListener("click", () => { void writeReview(); });
  verifyAlert.addEventListener("click", () => { void writeReview("verified"); });
  falsePositive.addEventListener("click", () => { void writeReview("false-positive"); });
  notesInput.addEventListener("input", () => {
    draft.text = notesInput.value; draft.dirty = true;
    reviewNotice.textContent = draft.text.length > 500 ? "Review notes must contain 500 characters or fewer." : "Unsaved notes.";
    renderReview();
  });
  data.subscribe(update);
  global.addEventListener("pagehide", () => {
    stopped = true; generation++; loading = false; writing = false; eligible = false; refresh.disabled = true; clear("Alert details paused");
  });
  function applyAccess(access) {
    if (currentUser?.id !== access?.user?.id) forgetDraft();
    authorized = access?.allowed === true;
    currentUser = access?.user ?? null;
    if (!authorized) { forgetDraft(); clear("Access to alert details was not granted."); return; }
    blocked = false;
    if (validLink) { update(data.getSnapshot()); data.start(); }
  }
  global.addEventListener("pageshow", (event) => {
    if (!event.persisted) return;
    stopped = false; authorized = false;
    const token = ++generation;
    Promise.resolve(global.AegironPageAccess?.ready).then((access) => {
      if (token !== generation || stopped) return;
      applyAccess(access);
    }).catch(() => {
      if (token !== generation || stopped) return;
      forgetDraft(); clear("Unable to verify page access.");
    });
  });
  clear(validLink ? "Checking page access…" : "Invalid or missing alert link. Open a record from Alerts.");
  Promise.resolve(global.AegironPageAccess?.ready).then((access) => {
    applyAccess(access);
  }).catch(() => clear("Unable to verify page access."));
})(window);
