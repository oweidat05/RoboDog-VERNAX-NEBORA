# Telemetry messages, reads and stable pagination

## Incoming message envelope

`POST /api/robots/:robotId/telemetry/samples` accepts this envelope:

```json
{
  "source": "esp32",
  "messageId": "esp32-boot7-104",
  "observedAt": "2026-09-15T12:00:00.000Z",
  "data": {
    "distanceSensors": {
      "frontCm": 72.5,
      "leftCm": 114,
      "rightCm": 96,
      "rearCm": null
    },
    "robotBattery": { "percentage": 83.5, "voltageV": 12.41 },
    "controllerBattery": { "percentage": 74, "voltageV": 4.06 },
    "orientation": { "rollDeg": 7.25, "pitchDeg": -3.5, "yawDeg": 142 }
  }
}
```

Replace the example timestamp with the actual measurement time. `receivedAt` is
assigned by the server. Allowed source labels are `esp32`, `slam-laptop`, and
`ai-worker`; the label is not proof of the sender's identity. `legacy` is reserved
for pre-migration records and is rejected for incoming messages.

`messageId` is 1–128 ASCII letters, digits, underscores or hyphens, starting with
a letter or digit. Producers must keep it unchanged for a retry and use a new ID
for a new message, including after a reboot (for example, include a boot ID).
`data` must contain at least one non-null recognized measurement. Optional groups
are `distanceSensors`, `robotBattery`, `controllerBattery`, `orientation`,
`communication`, `ai`, and `gps`. Latitude and longitude must be supplied together.

The ESP32 collects readings from its attached sensors. Four VL53L0X sensors supply
front/left/right/rear distances in **centimeters**; convert producer units before
sending. Missing or failed measurements use null, not a fabricated zero.
The public distance group is `distanceSensors`, including in responses and
`fieldMetadata`. Internal `ultrasonic*` fields, SQL columns and the
`ultrasonic-sensors` subsystem code remain unchanged. The old request envelope
with measurement groups at the top level is no longer accepted.

The message-identity migration and Prisma Client generation must be completed
before running ingestion against PostgreSQL with this service version. The
migration preserves existing rows with source `legacy` and message ID `legacy-<id>`.

## Latest values from partial messages

`GET /api/robots/:robotId/telemetry/latest` returns the latest non-null observation
for each measurement independently. A GPS-only message does not erase an earlier
battery, orientation, communication or distance reading from this response.

Existing numeric paths remain, such as `telemetry.robotBattery.percentage` and
`telemetry.gps.latitude`. Zero is a real measurement. A field never observed is null.
Omitted fields and explicit null both mean "this message has no observation"; they
are not commands to delete the last known value.

The response adds `telemetry.fieldMetadata` with matching paths. For example:

```json
{
  "robotBattery": { "percentage": 80 },
  "fieldMetadata": {
    "robotBattery": {
      "percentage": {
        "sampleId": 1,
        "observedAt": "2026-09-13T12:00:01.000Z",
        "receivedAt": "2026-09-13T12:00:01.000Z",
        "isStale": true
      }
    }
  }
}
```

This is an abbreviated portion of `telemetry`, not a complete request or response.
Use the metadata for that specific value when displaying its time or freshness.
The envelope's `id`, `observedAt` and `receivedAt` still identify the newest message;
the combined values need not all belong to that message.

The top-level `freshness` object gives `evaluatedAt` and `staleAfterMs`. The initial
validity period is 60 seconds, defined by `TELEMETRY_READING_MAX_AGE_MS` in
`src/services/telemetry-read.service.js`. Old values remain available as last-known
values, with `isStale: true`. A future device timestamp cannot extend validity past
the original server receipt. Tune this policy after agreeing producer cadences.

## Chart history

`GET /api/robots/:robotId/telemetry/history` selects the latest non-null observation
of each field within each bucket. Battery and GPS messages in the same bucket both
survive. A measurement is not carried into a later bucket without an observation.

`fieldMetadata` records the original sample and times for each plotted value.
Historical metadata has no present-day `isStale` label. An entirely empty bucket is
omitted; clients should leave a gap rather than fabricate an observation.

The envelope time is the newest message in that bucket. For an individual series,
use its field metadata time if plotting exact observation times. Buckets are anchored
to `windowStart`, and the existing effective interval keeps the result within 1000 points.
`sourceSampleCount` counts raw messages; `pointCount` counts returned buckets.

## Raw pages: reuse the snapshot

Raw pages and POST acknowledgements still represent individual stored messages.
They do not combine measurements; null fields are preserved there.

1. Request page 1 without `snapshot` to open a fresh view.
2. Copy the response's `snapshot` unchanged into every subsequent page request.
3. Keep the same robot and range. When changing page size, return to page 1;
   the same snapshot can be reused to keep the same dataset.
4. Omit the snapshot on page 1 when the user explicitly refreshes for newer data.

```text
GET /api/robots/:robotId/telemetry/samples?range=1h&page=1&pageSize=50
GET /api/robots/:robotId/telemetry/samples?range=1h&page=2&pageSize=50&snapshot=<returned snapshot>
```

The first response retains `windowStart`, `windowEnd`, `page`, `pageSize`,
`totalCount`, `totalPages`, `samples` and adds `snapshot`.
Page 2 or later without a snapshot now returns 400. Malformed tokens and tokens for
another robot/range also return 400. An empty view stays empty until refreshed.

The token fixes the time window and greatest committed telemetry ID. Later messages
are excluded even if their observation times are backdated. It is query state, not a
login credential; the existing authentication middleware still applies.

## Concurrent ingestion

Both telemetry ingestion and creation of a new view lock the robot row using
`FOR NO KEY UPDATE`, before a telemetry ID is allocated. This prevents an in-flight
insert from appearing unexpectedly inside an already opened view.

The first view uses Read Committed so it sees the previous writer after waiting.
Continued pages use Repeatable Read to keep their count and returned rows consistent
within the request. The lock is scoped to one robot.

This contract assumes append-only telemetry through the service and the existing
ascending, non-cycling ID sequence with CACHE 1. Future importers must use the same
gate; direct inserts, deletes, updates, or sequence reconfiguration require reviewing
pagination guarantees. There is no telemetry deletion/update endpoint in this change.

Ingestion uniqueness is `(robotId, source, messageId)`. Different sources can use
the same timestamp and message ID, and one source can send different message IDs
at the same timestamp. A new message returns 201. Retrying the same identity with
the same observation time and equivalent parsed measurements returns 200 and the
original record; decimal comparisons use the stored precision. Changing the time
or measurements while reusing an identity returns 409 and preserves the original.

## Verification

From the backend directory:

```powershell
npm test
npm run test:telemetry:db
```

The first command uses mocked persistence and needs no database connection.
The second requires the configured local PostgreSQL connection. Measurement fixtures
exist only inside SELECT statements in read-only transactions. The gate check briefly
locks an existing robot row without changing it, and skips if no robot has been seeded.
No persistent test readings, table changes, migrations or Prisma generation are required.
