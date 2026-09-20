BEGIN;

ALTER TABLE "telemetry_samples"
ADD COLUMN "source" VARCHAR(50),
ADD COLUMN "message_id" VARCHAR(128);

UPDATE "telemetry_samples"
SET
  "source" = 'legacy',
  "message_id" = 'legacy-' || "id"::text;

ALTER TABLE "telemetry_samples"
ALTER COLUMN "source" SET NOT NULL,
ALTER COLUMN "message_id" SET NOT NULL;

CREATE UNIQUE INDEX
"telemetry_samples_robot_id_source_message_id_key"
ON "telemetry_samples" ("robot_id", "source", "message_id");

CREATE INDEX
"telemetry_samples_robot_id_observed_at_idx"
ON "telemetry_samples" ("robot_id", "observed_at");

DROP INDEX "telemetry_samples_robot_id_observed_at_key";

COMMIT;