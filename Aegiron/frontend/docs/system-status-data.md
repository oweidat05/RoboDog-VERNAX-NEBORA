# Shared subsystem health

Dashboard, Live Monitoring and System Status load `shared/reading-utils.js`,
`data/robot-data.js`, then `data/system-status-data.js` before their page script.
Dashboard and Live Monitoring also load `components/subsystem-status.js` to
render their health cards and summary rows from the same freshness rules.

`aegironSystemStatusData` exposes `getSnapshot`, `subscribe`, `start`, and `stop`.
It follows the selected robot from `aegironRobotData` and requests
`/api/robots/:robotId/system-status` when robot data is ready, with at least ten
seconds between periodic request starts. A selection change requests new health
as soon as the robot is ready. Requests cannot overlap; generation checks reject
responses from an earlier selection, including A → B → A. All consumers in a
page share this manager. Separate browser tabs still make their own requests.

The existing page access check runs before requests. Authentication or permission
failure stops further health requests. Network failures clear the current response;
later successful requests recover. Stopping the health manager unsubscribes from
robot updates and clears its state without stopping telemetry or the header.

`getFreshHealthState` uses `status`, `isStale`, `checkedAt`, optional `receivedAt`,
and `freshness.staleAfterMs`. Online and degraded reports also require a fresh
heartbeat when supplied. A fresh offline assessment may have an old heartbeat.
Missing, invalid, or expired reports display No Data. All three pages reevaluate locally
every second; this display timer sends no requests.

The backend exposes `receivedAt` using monitor completion time, falling back to
monitor start time, matching its own freshness calculation. Legacy reports without
a monitor run have a null receipt time. This adds a response field, not a database
column or migration.

System Status separately requests heartbeat history. Current health refreshes and
local expiry preserve the last successful history, its timestamps, and events.
A failed history request clears its displayed cells and reports the failure without
discarding valid current health. Switching robots clears both current and historical
data. Dashboard card mappings are robot-controller, esp32-cam, ai-worker, and
controller-link; an online health report alone does not prove video is streaming.

Live Monitoring uses the same four codes, including both AI Worker summaries.
Its one-second display refresh does not add health requests. Dashboard Storage
uses the storage subsystem. Robot Uptime shows the robot-controller's reported
uptimeSeconds only while online or degraded and fresh; it does not increment
locally or represent backend uptime. Invalid or absent durations show No Data.
The AI Worker label describes service health, not proof that a model is loaded.
The backend now measures the shared `backend-server` and `database` subsystems itself;
device/AI/storage health still needs its own producer. The local sensor demo excludes
these two measured services. See `backend/docs/local-health-monitor.md` for the
periodic probes and why a database outage cannot be persisted during the outage.
Current Mode and Temperature now use ESP32 `robotState` telemetry. Inference Engine,
Processing Time and Objects Detected use one complete AI telemetry frame; the shared
widgets require identical field provenance and fresh data. These values describe
reported runtime observations, separate from service health. Missing or expired
measurements show No Data. See the [runtime contract](../../backend/docs/runtime-telemetry.md)
for the five fields, the inline details panel and producer integration. Camera and alert
integration use their separate shared data managers; a health report does not substitute
for a stream response or a detection record.

Run `npm run test:frontend` from the backend directory. These tests use simulated
responses and clocks; they do not connect to physical sensors or write database data.
