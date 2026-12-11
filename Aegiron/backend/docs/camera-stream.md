# Camera stream: ESP32-CAM → backend → browser

## Transport assumption

This implementation expects HTTP MJPEG: a continuously streamed
`multipart/x-mixed-replace` response containing JPEG parts. The ESP32-CAM
developer must confirm the actual firmware URL, port and response format.
It does not accept RTSP, HLS, WebRTC or a still-image endpoint.

The framing follows the HTTP MJPEG pattern in Espressif's CameraWebServer example:
https://github.com/espressif/arduino-esp32/blob/master/libraries/ESP32/examples/Camera/CameraWebServer/app_httpd.cpp

## Local configuration

The Camera record already identifies the camera by code. In backend/.env, add a
JSON object whose keys exactly match those database codes. Example only; replace
the address with the actual camera address reachable from the backend computer:

```dotenv
CAMERA_STREAM_URLS={"ESP32-CAM-01":"http://192.168.1.50:81/stream"}
```

Restart the backend after editing .env. Refresh Dashboard or Live Monitoring
(or use Reload cameras). Do not paste the example address unchanged unless it
really belongs to that device. An absent mapping shows "No stream configured for
this camera" and stops automatic retries until a reload or Start Stream action.
Multiple cameras can be configured as additional code/URL pairs.

No migration, generated Prisma client update, seed or telemetry message is needed.
Configuration is server-side; the upstream address is not returned to the browser.
Only HTTP/HTTPS URLs without embedded credentials or fragments are accepted;
redirects are rejected. Camera-side authentication is not implemented here.

## Request flow and files

1. Existing camera-data.js loads registered cameras for the selected robot.
2. camera-feed.js supplies that robot/camera selection to camera-stream.js.
3. The player uses robot-api.js to fetch
   `GET /api/robots/:robotId/cameras/:cameraId/stream`, with the existing session.
4. robot.routes.js applies the existing authentication, password-change and
   robot:read checks. No role policy was changed.
5. camera.controller.js calls camera-stream.service.js to check UUIDs, camera
   ownership and configuration, then attaches the viewer to camera-stream-relay.js.
6. The relay opens one upstream connection per camera/URL and shares it among
   viewers. The browser parses JPEG parts and displays successfully decoded frames.

## Playback behavior

- Both pages use the same player. LIVE appears only after a decoded frame.
- Resolution comes from the decoded image. FPS shown measures frames displayed
  by this browser, not a configured camera capture rate. Intermediate frames in a
  received batch can be skipped to avoid displaying an old backlog.
- The timestamp is when this browser last decoded a frame, not the device's
  capture time. MJPEG supplies no trusted capture timestamp in this contract.
- After 12 seconds without a decoded frame, the player clears the old image,
  resolution, timestamp and capture availability, then reconnects. Retry delays
  grow from 1 second to at most 15 seconds. A good frame resets that delay.
- Backend fetch/read idle timeout is 15 seconds. Each slow viewer can queue up
  to 1 MiB of later stream bytes while the relay keeps sending to other viewers.
  When that connection drains, the relay sends the queued bytes in order.
  Exceeding the byte limit or waiting 5 seconds for drain closes that viewer's
  connection. The upstream closes when no viewers remain.
- A viewer connection ends after 60 seconds so the next request runs the existing
  authorization checks again. This can cause a brief reconnect gap; an already
  open connection does not immediately detect every session/permission change.
- Live Monitoring's Stop/Start Stream controls the local viewer only. Reloading
  metadata does not override a deliberate stop. Leaving the page releases it.
- Switching cameras aborts the old request, clears its image and ignores stale
  replies. Failed or unavailable streams never imply a healthy device.
- Capture Image downloads the current frame locally; it does not save it in DB.
- Resolution/frame-rate controls are disabled because no firmware settings API
  exists yet. Raw video is independent of AI detection availability. AI result
  ingestion, overlays and alert panels remain separate work.

## Verification and remaining hardware check

Run from backend:

```powershell
npm test
npm run test:frontend
```

Backend tests use a real local HTTP multipart source and simulated database
lookups. They verify source configuration, camera ownership, one upstream for
multiple viewers, disconnect cleanup, wrong content type and idle timeout.
In-memory stream tests also verify independent viewer progress, ordered
delivery after drain, queue limits and reconnection after the source closes.
Frontend tests use mocked image decoding/DOM and verify split multipart frames,
frames without Content-Length, size/type rejection, playback freshness, retries,
camera switching, manual stop and authentication failure. They are not a real
ESP32-CAM or browser image-decoder compatibility test.

Before declaring hardware integration complete, configure the actual device URL,
confirm a moving image in both pages, unplug/reconnect the camera, try Stop/Start
and Capture Image, and verify simultaneous viewers do not exhaust the device.
Confirm that any reverse proxy allows streaming without buffering, and that the
backend machine can reach the camera. Do not infer camera online status from the
presence of its database record.
