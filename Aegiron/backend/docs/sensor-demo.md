# Local sensor demo

Run from `backend` while the backend server and frontend are available:

```powershell
npm run demo:sensors
```

The script writes synthetic readings through the existing telemetry and system-status
service functions every five seconds for up to 30 minutes. It does not make HTTP
requests or test device authentication. Normal API authentication remains unchanged.
It only accepts a local `aegiron_dev` database and refuses production mode.
The target is the existing `AEGIRON-01`; no accounts, robots or subsystems are created.

```powershell
npm run demo:stop
npm run demo:sensors -- --minutes=10
npm run demo:sensors -- --once
```

Only one run per checkout can be active. Ctrl+C also stops a foreground run.
There is no automatic startup, scheduled task, or change to `npm run dev`.

## What is simulated

- ESP32: four distances in cm, batteries, orientation and communication quality.
- SLAM laptop: example GPS coordinates near Amman, not actual location data or a map.
- AI worker: inference load only, not detections or an annotated video.
- Health: online snapshots for active robot/shared subsystems; periodically degraded
  AI state and recovery, producing labelled `[DEMO]` system events.

All online states here are simulated, including camera/backend/database entries;
they do not certify the devices or services. Existing System Status displays normal
health cards without a global demo banner. Treat them as demo values while this is running.
The script changes neither page layouts nor the 60-second freshness policy.
History fills only as the simulator runs; no past heartbeat samples are fabricated.

## Stored data and traceability

This creates persistent development data. Every telemetry message ID starts with
`demo-<run UUID>-`. For each run, a JSONL ledger in the OS temporary directory records
the exact telemetry IDs and monitor-run IDs; its path is printed at startup and exit.
Health samples and generated events reference those monitor runs. Keep the ledger
if later removing demo history is needed. The script does not delete existing data
or automatically clean up records when stopping.

After stopping, live readings become stale after about one minute, while history
remains available. Stop this producer before testing real devices: it writes to the
same robot, and newer synthetic values could otherwise mask hardware readings.
