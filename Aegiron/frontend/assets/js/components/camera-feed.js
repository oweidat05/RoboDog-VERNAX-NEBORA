const cameraPanels =
  document.querySelectorAll(
    ".camera-panel"
  );
cameraPanels.forEach((cameraPanel) => {
  const fullscreenButton =
    cameraPanel.querySelector(
      ".camera-fullscreen-button"
    );

  const captureButton =
    cameraPanel.querySelector(
      "[data-camera-capture]"
    );

  const cameraFeedMedia =
    cameraPanel.querySelector(
      ".camera-feed-media"
    );

  if (fullscreenButton) {
    fullscreenButton.addEventListener(
      "click",
      async () => {
        try {
          const isCurrentPanelFullscreen =
            document.fullscreenElement ===
            cameraPanel;

          if (isCurrentPanelFullscreen) {
            await document.exitFullscreen();
            return;
          }

          if (document.fullscreenElement) {
            await document.exitFullscreen();
          }

          await cameraPanel.requestFullscreen();
        } catch (error) {
          console.error(
            "Unable to change fullscreen mode:",
            error
          );
        }
      }
    );
  }
  if (captureButton && cameraFeedMedia) {
  captureButton.addEventListener(
    "click",
    () => {
      const isImage = cameraFeedMedia.tagName === "IMG";
      const hasCurrentFrame = isImage
        ? cameraPanel.dataset.streamState === "active" && cameraFeedMedia.naturalWidth > 0
        : cameraFeedMedia.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA;

      if (!hasCurrentFrame) {
        console.warn(
          "No camera frame is available to capture."
        );

        return;
      }

      const captureCanvas =
        document.createElement(
          "canvas"
        );

      captureCanvas.width =
        isImage ? cameraFeedMedia.naturalWidth : cameraFeedMedia.videoWidth;

      captureCanvas.height =
        isImage ? cameraFeedMedia.naturalHeight : cameraFeedMedia.videoHeight;

      const captureContext =
        captureCanvas.getContext("2d");

      if (!captureContext) {
        console.error(
          "Unable to create the capture canvas."
        );

        return;
      }

      try {
        captureContext.drawImage(
          cameraFeedMedia,
          0,
          0,
          captureCanvas.width,
          captureCanvas.height
        );

        captureCanvas.toBlob(
          (imageBlob) => {
            if (!imageBlob) {
              console.error(
                "Unable to create the captured image."
              );

              return;
            }

            const imageUrl =
              URL.createObjectURL(
                imageBlob
              );

            const downloadLink =
              document.createElement(
                "a"
              );

            downloadLink.href =
              imageUrl;

            downloadLink.download =
              `aegiron-capture-${Date.now()}.png`;

            document.body.append(
              downloadLink
            );

            downloadLink.click();
            downloadLink.remove();

            URL.revokeObjectURL(
              imageUrl
            );
          },
          "image/png"
        );
      } catch (error) {
        console.error(
          "Unable to capture the camera frame:",
          error
        );
      }
    }
  );
}
});

// Registered camera metadata is independent of video playback or device health.
(function connectCameraMetadata(global) {
  const data = global.aegironCameraData;
  const panels = [...cameraPanels].filter((panel) =>
    panel.querySelector("[data-camera-code]")
  );
  if (!data || panels.length === 0) return;
  const streams = new Map(panels.map((panel) => [panel, global.aegironCameraStream?.create(panel)]));

  const cameraSelect = document.getElementById("live-camera-select");
  let robotId = null;
  let selectedCameraId = null;
  let optionsKey = null;

  function render(snapshot) {
    if (snapshot.robotId !== robotId) {
      robotId = snapshot.robotId;
      selectedCameraId = null;
    }

    const ready = Boolean(robotId) && snapshot.hasLoaded
      && !snapshot.isLoading && !snapshot.error;
    const cameras = ready ? snapshot.cameras : [];
    if (ready && !cameras.some((camera) => camera.id === selectedCameraId)) {
      // The API sorts by code; with no selection, use its first registered camera.
      selectedCameraId = cameras[0]?.id ?? null;
    }
    const camera = cameras.find((item) => item.id === selectedCameraId);
    const placeholder = !robotId ? "No camera selected"
      : snapshot.isLoading ? "Loading cameras…"
      : snapshot.error ? "Camera list unavailable"
      : snapshot.hasLoaded ? "No cameras registered"
      : "Waiting for camera list";

    if (cameraSelect) {
      const key = JSON.stringify([robotId, cameras, placeholder]);
      if (key !== optionsKey) {
        const options = cameras.length ? cameras.map((item) => {
          const option = document.createElement("option");
          option.value = item.id;
          option.textContent = `${item.code} — ${item.name}`;
          return option;
        }) : [Object.assign(document.createElement("option"), {
          value: "", textContent: placeholder,
        })];
        cameraSelect.replaceChildren(...options);
        optionsKey = key;
      }
      cameraSelect.value = camera?.id ?? "";
      cameraSelect.disabled = cameras.length === 0;
    }

    for (const panel of panels) {
      streams.get(panel)?.select(robotId, camera?.id ?? null);
      panel.dataset.cameraId = camera?.id ?? "";
      panel.querySelector("[data-camera-code]").textContent = camera?.code ?? placeholder;
      const name = panel.querySelector("[data-camera-name]");
      if (name) name.textContent = camera?.name ?? "";
      const title = panel.querySelector("[data-camera-title]");
      if (title) title.textContent = camera?.name ?? "Camera Feed";
      const media = panel.querySelector(".camera-feed-media");
      if (media) media.setAttribute("aria-label", camera
        ? `Camera feed: ${camera.name} (${camera.code})` : "Camera feed; no camera selected");
      const reload = panel.querySelector("[data-camera-reload]");
      if (reload) {
        reload.disabled = !robotId || snapshot.isLoading
          || [401, 403].includes(snapshot.error?.status);
        reload.textContent = snapshot.isLoading ? "Loading…"
          : snapshot.error ? "Retry cameras" : "Reload cameras";
      }
    }
  }

  cameraSelect?.addEventListener("change", () => {
    const snapshot = data.getSnapshot();
    if (snapshot.isLoading || snapshot.error) return;
    if (!snapshot.cameras.some((camera) => camera.id === cameraSelect.value)) return;
    selectedCameraId = cameraSelect.value;
    render(snapshot);
  });
  for (const panel of panels) {
    panel.querySelector("[data-camera-reload]")?.addEventListener("click", () => {
      void data.refresh().catch((error) => {
        console.error("Could not refresh camera list:", error);
      });
    });
  }
  data.subscribe(render);
  render(data.getSnapshot());
  data.start();
})(window);
