# Shared current telemetry widgets

Dashboard, Live Monitoring and Telemetry render current batteries, orientation,
communication quality, four distance directions and GPS through
`assets/js/components/telemetry-widgets.js`. No backend schema or API changed.

Data flow:

1. `robot-data.js` fetches the selected robot's latest response once per cycle.
2. Page subscribers pass `{ telemetry, freshness }` to
   `window.aegironTelemetryWidgets.render(document, snapshot)`.
3. `reading-utils.js` checks each field's own metadata and freshness deadline.
4. The renderer updates every matching widget, including both battery and
   communication displays on Dashboard. A one-second display timer expires
   cached values without making another request.

Each metric container declares `data-metric` (`robot-battery`,
`controller-battery`, `roll`, `pitch`, `yaw`, `communication-quality`). Existing
bar, ring and text classes retain their page layout. The shared renderer uses
the same units and precision on every page: percentage/angle/distance one decimal,
voltage two decimals, latitude/longitude six decimals. Missing values show `—`;
zero is a valid measurement. Missing gauges lose their numeric accessibility
attributes. Communication labels/colors use the same bands as the shared header.

Distance containers declare `data-distance-field` (`frontCm`, `leftCm`,
`rightCm`, `rearCm`). These are VL53L0X distances in centimeters. `Measured`
means a current reading, not a claim that the path is safe. The 150 cm minimum
gauge scale is for display only and expands for larger readings. Four columns
become two on narrow screens (existing page-specific responsive rules may
further reduce the column count).

GPS text declares `data-gps-field`. Latitude and longitude must both be fresh,
within geographic bounds and from the same sample and observation time. The
map button checks freshness again on click and opens Google Maps; no embedded
map or SLAM output is implied. Map handlers attach once despite repeated renders.
Altitude and satellite count, where shown, retain their own freshness checks.

The component does not fetch data, inject HTML, submit readings, or alter camera
controls. Telemetry's historical charts, paging and CSV export remain separate.
Dashboard's historical charts, service health, alerts, mode and other unrelated
placeholders are not connected by this change. Detection Details retains its
historical event position rather than substituting the current robot position.

Validation: `npm run test:frontend` from backend covers manager integration,
matching repeated widgets, valid zero values, absent/invalid readings, expiry,
GPS sample pairing and map click behavior. Browser rendering was also checked
against all three actual HTML templates using synthetic in-memory readings;
those checks do not insert database records or validate the physical ESP32.
