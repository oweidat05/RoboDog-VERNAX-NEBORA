# Shared robot connection indicator

Every page containing `data-system-meta-container` loads the existing robot API
client, `shared/reading-utils.js`, `data/robot-data.js`, then
`components/system-meta.js` (all under `assets/js`). The header subscribes to the
data manager; it makes no HTTP requests. The manager waits for the existing page
access check and does not change authorization.

The data manager reads `/api/robots`, then
`/api/robots/:robotId/telemetry/latest` every five seconds. It uses
`telemetry.communication.qualityPercentage` and the corresponding field metadata
and `freshness.staleAfterMs`. A local one-second check expires readings while a
network request is pending. Failed requests, missing readings and expired readings
display **No Data**. This is robot communication quality, not the browser device's
Wi-Fi signal strength.

All pages share these display bands and icon assets:

| Quality | Label | Colour | Lit arcs |
| --- | --- | --- | --- |
| 75–100% | Strong | Green | 3 |
| 40–<75% | Fair | Yellow | 2 |
| >0–<40% | Weak | Orange | 1 |
| 0% | No Signal | Red | 0 |
| Missing/expired | No Data | Grey | 0 |

The percentage is available in the tooltip. CSS lives in the shared
`assets/css/components/page-header.css`; markup lives in `components/system-meta.html`.
The default robot is the first available robot. A page with a robot selector can
mark it `data-system-meta-source`; the shared component follows its value and change
events. Telemetry uses this attribute. Old responses are ignored after switching.

No new backend route or database field is needed. The header, Telemetry,
System Status, Dashboard and Live Monitoring now subscribe to the manager for the robot list,
selection and latest readings. There is one latest-reading request per manager
cycle within each open page, not one per component. Browser tabs still have
independent managers. Current sensor widgets on Dashboard, Live Monitoring and
Telemetry now share `components/telemetry-widgets.js`; charts and subsystem health
on Dashboard/Live Monitoring remain separate follow-up work.

Telemetry refreshes history and the live raw-record table after a manager cycle
completes, and immediately for user filter changes. Browsing a table snapshot
continues to pause table polling. System Status requests health and heartbeat
history on ready manager notifications, at least ten seconds apart (or immediately
after changing robot). Neither page requests the robot list or latest telemetry.
Failed latest readings do not discard independently available history or health.
Robot-list failures clear the selection and the associated display.
Test with `npm run test:frontend` from backend.

The manager exposes `getSnapshot`, `subscribe`, `start`, `stop`, and `selectRobot`.
`subscribe` returns an unsubscribe function; callers render the initial snapshot
explicitly. Repeated starts create only one polling timer. Ordinary polling skips
in-flight requests, while robot changes queue one refresh for the final selection.
Changing robot or stopping invalidates late responses without cancelling the
underlying request. Restart waits for an old request to settle before fetching
again. Permission failures stop polling for this document. Network failures clear
current readings and allow a later poll to recover. `hasLoaded` distinguishes
initial/selection loading from a completed empty response. If only the latest
request fails, the successfully fetched robot list and selection remain available
so page-specific requests can continue.

The header retains a one-second display-only timer to expire cached readings;
it does not fetch data. The timer is cleared when no telemetry is available.
