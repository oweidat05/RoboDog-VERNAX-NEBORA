const streamToggleButton =
  document.querySelector(
    "[data-stream-toggle]"
  );

const streamToggleLabel =
  document.querySelector(
    "[data-stream-toggle-label]"
  );

const cameraFeedStage =
  document.querySelector(
    ".camera-feed-stage"
  );

const cameraFeedMedia =
  document.getElementById("live-monitoring-camera-feed");

const cameraFeedStatus =
  document.getElementById("live-monitoring-camera-status");
  if (
  streamToggleButton &&
  streamToggleLabel &&
  cameraFeedStage &&
  cameraFeedMedia &&
  cameraFeedStatus
) {
  streamToggleButton.addEventListener(
    "click",
    () => {
      const isStreamActive =
        streamToggleButton.dataset
          .streamState === "active";

      if (isStreamActive) {
        cameraFeedMedia.pause();

        cameraFeedStage.dataset
          .streamState = "stopped";

        streamToggleButton.dataset
          .streamState = "stopped";

        cameraFeedStatus.textContent =
          "Stream stopped";

        streamToggleLabel.textContent =
          "Start Stream";

        return;
      }

      cameraFeedStage.dataset
        .streamState = "waiting";

      streamToggleButton.dataset
        .streamState = "active";

      cameraFeedStatus.textContent =
        "Waiting for camera stream";

      streamToggleLabel.textContent =
        "Stop Stream";
    }
  );
}