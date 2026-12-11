-- Match the latest query's effective observation time and tie-breakers.
-- PostgreSQL requires concurrent index creation to run as a standalone statement.
CREATE INDEX CONCURRENTLY "telemetry_samples_robot_latest_idx"
ON "telemetry_samples" ("robot_id", (LEAST("observed_at", "received_at")) DESC, "received_at" DESC, "id" DESC);
