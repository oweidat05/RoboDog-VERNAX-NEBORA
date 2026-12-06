# System Status: current behavior

## Freshness

`src/config/system-status.js` defines an initial 60-second validity period.
Tune this value after agreeing how often each monitoring producer reports.

`GET /api/robots/:robotId/system-status` evaluates every subsystem at the same
`freshness.evaluatedAt` time. `freshness.staleAfterMs` exposes the applied policy.

- No stored sample: `status: "no-data"`, `reportedStatus: null`, `isStale: false`.
- Assessment age at least 60 seconds: `status: "no-data"`, `isStale: true`.
- The original monitor run's server completion time also bounds validity to 60 seconds
  (start time is the fallback). A device clock ahead of the server or an exact retry
  cannot extend freshness beyond this bound.
- A reported online/degraded state also needs a fresh heartbeat when one is supplied.
- A recent offline assessment remains offline even if its last heartbeat is old.
- When no heartbeat is supplied, the assessment's `checkedAt` determines freshness.

`reportedStatus` preserves the last submitted state. Timestamps, latency and uptime
remain the recorded values; clients must respect `isStale` when displaying them.
An expired sample is unknown current health, not proof that the device is offline.

This is a read-time calculation. It does not rewrite samples or create timeout events.
The server now runs an independent local monitor for `backend-server` and `database`.
Other subsystems still require their own producers. See
[local-health-monitor.md](local-health-monitor.md) for probes, configuration and outage limits.

## History and snapshot acknowledgements

Heartbeat history remains 30 one-minute buckets. Each bucket uses its latest sample;
an empty minute is `no-data`. Historical samples are evaluated at their own `checkedAt`,
so a genuinely online observation 20 minutes ago remains online in history.
An online claim with an already expired heartbeat is `no-data` even in that bucket.

A snapshot POST acknowledges the submitted observation, not its current freshness.
Exact retries still return the original snapshot; differing data at the same timestamp
still conflicts. Current status should be read through the GET endpoint.

## Timestamps

System Status and Telemetry share `parseRfc3339Timestamp` in `src/utils/timestamp.js`.
The parser requires a real calendar date, time including seconds, and explicit timezone.
For example, `2026-09-12T12:00:00Z` and `2026-09-12T15:00:00+03:00` are the same instant.
Impossible dates and dates without a timezone return HTTP 400.

Snapshot checks still reject timestamps more than five minutes ahead of the server,
and a `lastHeartbeatAt` later than `checkedAt`. Optional heartbeats remain optional.

## Frontend policy

The overall card, ring and note share this order:
offline -> Critical; degraded -> Degraded; missing data -> Unknown; all online -> Excellent.
An empty list is Unknown. The ring's percentage counts online subsystems, not a separate
health grade. It shows no percentage when all current observations are missing.

The page uses authenticated API data with automatic refresh and server history time labels.
No history is fabricated from a current status: only the supplied 30-cell history populates
the grid. Refresh failures invalidate live claims; explicitly labelled historical data
can remain visible. Locally simulated device data remains simulated even when displayed
beside actual backend/database checks.

## Regression checks

Run from the backend directory with the project's Node.js 24 runtime:

```powershell
npm test
npm run test:frontend
npm run test:health-monitor:db
```

Unit service tests use database doubles. The separate health-monitor integration command
connects to the configured local development database and rolls its fixture writes back.
The module-mocking flag is confined to tests. The monitor uses existing seeded subsystem
rows and existing tables; no new migration or Prisma generation is needed.
