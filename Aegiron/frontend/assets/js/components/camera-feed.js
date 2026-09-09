const cameraPanels =
  document.querySelectorAll(
    ".camera-panel"
  );
  const cameraSettingsStorageKey =
  "aegiron-camera-settings";

const resolutionSelect =
  document.getElementById(
    "live-resolution-select"
  );

const frameRateSelect =
  document.getElementById(
    "live-frame-rate-select"
  );

const resolutionMetaElements =
  document.querySelectorAll(
    '[data-camera-meta="resolution"]'
  );

const frameRateMetaElements =
  document.querySelectorAll(
    '[data-camera-meta="frame-rate"]'
  );
  function updateCameraMeta(
  metaElements,
  newValue
) {
  metaElements.forEach(
    (metaElement) => {
      metaElement.textContent =
        newValue;
    }
  );
}
if (resolutionSelect) {
  resolutionSelect.addEventListener(
    "change",
    () => {
      updateCameraMeta(
        resolutionMetaElements,
        resolutionSelect.value
      );
    }
  );
}

if (frameRateSelect) {
  frameRateSelect.addEventListener(
    "change",
    () => {
      updateCameraMeta(
        frameRateMetaElements,
        `${frameRateSelect.value} FPS`
      );
    }
  );
}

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
      const hasCurrentFrame =
        cameraFeedMedia.readyState >=
        HTMLMediaElement.HAVE_CURRENT_DATA;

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
        cameraFeedMedia.videoWidth;

      captureCanvas.height =
        cameraFeedMedia.videoHeight;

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