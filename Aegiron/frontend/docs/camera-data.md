# Registered camera metadata

Dashboard and Live Monitoring load robot-api.js, robot-data.js, camera-data.js,
then camera-stream.js and camera-feed.js. The shared camera component starts aegironCameraData once
and subscribes to its snapshots. The manager follows the selected robot, requests
GET /api/robots/:robotId/cameras, and ignores replies from older selections or
from before stop(). Camera requests are not repeated with each telemetry tick.

The API returns { cameras: [{ id, code, name }] }; records must have nonempty
string fields and distinct IDs. An empty array is a valid result. Errors clear
the previous records. Reload cameras retries explicitly; repeated clicks cannot
overlap requests for the current selection. Authorization errors disable the UI
retry button. The manager uses the existing page access check and session API.

The component writes metadata using textContent and updates the image's accessible
label. Both pages default to the first camera in the server's code ordering.
Live Monitoring's existing camera select uses actual IDs and preserves its selected
camera on reload when that record still exists. Selections are local to each page;
changing robot resets them. Loading, error, empty list and no selected robot have
distinct visible messages. The component activates only on panels with data-camera-code.

These are registered database records, not evidence of a connected camera or a
working stream. The shared stream player connects the selected camera through
the backend. See ../../backend/docs/camera-stream.md for server configuration,
the HTTP MJPEG assumption and hardware verification still required. No database
migration is required. AI detections and camera settings are separate integrations.

Run npm run test:frontend from backend. Camera tests use simulated replies and
check stale requests, stop/restart, retries, response validation, selection and
page script order. Stream tests also check multipart framing, frame expiry,
playback state, retry and stop behavior; they do not connect to physical hardware.
