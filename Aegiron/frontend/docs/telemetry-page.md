# Telemetry page

`assets/js/pages/telemetry.js` uses `assets/js/api/robot-api.js` and the existing
authenticated robot endpoints. It does not create readings or bypass authentication.
The robot list, selected robot and latest readings come from `data/robot-data.js`;
the page and shared header subscribe to the same snapshot. History, raw-table
pagination and CSV export still use their dedicated API methods. The one-second
page timer only expires current cards; it does not fetch or redraw historical data.

- Current cards use each field's freshness metadata. Values expire locally as well
  as on the server; old measurements are not presented as current sensor readings.
- History uses 1h/6h/24h and the requested 1/5/10-second rate. The backend may widen
  buckets to keep the chart below its point limit. All chart range selectors share
  the same range. Missing buckets break lines.
- GPS history plots longitude against latitude, matching the two coordinates by
  their original sample ID and timestamp. This is a coordinate plot, not a SLAM
  map or a distance-preserving geographic projection. Large longitude-wrap jumps
  break the path. A single observation is still visible as a marker.
- The raw table shows 50 original messages per page, newest first. Partial messages
  have empty measurements displayed as an em dash, never fabricated zeroes. Display
  numbers use up to 3 decimals (6 for coordinates); CSV retains the API values.
- Previous/next pause automatic table updates and reuse the server's snapshot.
  The refresh-arrow button starts a new snapshot on page 1 and resumes live updates.
  Charts and cards continue refreshing while browsing historical table pages.
- Changing range or robot invalidates pending results and resets the table.

## CSV export

Export starts a **new snapshot** for the selected robot and range, independently
of the table's current page. It retrieves all pages, 100 records per request, with
the same snapshot, window and count. It checks page lengths and duplicate IDs and
only initiates a download once every page has succeeded. Empty ranges produce a
message, not an empty download. Times in the file are UTC.
The completed file remains available through Download CSV if the browser defers
the automatic download. Its temporary URL is released on the next export or when
the document is closed.

The 20 columns include IDs, observation/receipt times, orientation, both batteries
(percent and volts), communication, AI load, GPS, and all four distances. Missing
values are blank. The file is UTF-8 with a BOM and CRLF rows.

The progress message and Cancel export button remain visible while collecting
pages. Cancellation takes effect after the current request completes or times out
(the shared API client has an 8-second timeout). No partial file is downloaded.
Robot/range controls are disabled during export. To bound browser memory, exports
over 64 MiB of CSV stop with a message asking for a shorter range.

## Validation

From `Aegiron/backend`: `npm run test:frontend`.
`frontend/tests/telemetry-page.test.cjs` covers CSV completeness/cancellation,
snapshot pagination, late responses, freshness, and GPS pairs. Browser preview
testing uses isolated synthetic responses; live authenticated database and ESP32
testing remains a separate integration check.
