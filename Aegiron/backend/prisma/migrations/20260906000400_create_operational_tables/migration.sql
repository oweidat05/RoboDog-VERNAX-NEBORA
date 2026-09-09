-- CreateEnum
CREATE TYPE "audit_actor_kind"
AS ENUM ('user', 'system', 'anonymous');

-- CreateEnum
CREATE TYPE "subsystem_health_state"
AS ENUM ('online', 'degraded', 'offline', 'no_data');

-- CreateEnum
CREATE TYPE "monitor_run_status"
AS ENUM ('running', 'completed', 'partial', 'failed');

-- CreateEnum
CREATE TYPE "system_event_type"
AS ENUM ('degraded', 'offline', 'no_data', 'recovery');


-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actor_kind" "audit_actor_kind" NOT NULL,
    "actor_user_id" UUID,
    "action" VARCHAR(100) NOT NULL,
    "target_type" VARCHAR(50),
    "target_id" VARCHAR(100),
    "client_ip" INET,
    "user_agent" VARCHAR(512),
    "metadata" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "audit_logs_pkey"
        PRIMARY KEY ("id")
);


-- CreateTable
CREATE TABLE "telemetry_samples" (
    "id" SERIAL NOT NULL,
    "robot_id" UUID NOT NULL,
    "observed_at" TIMESTAMPTZ(3) NOT NULL,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "robot_battery_pct" DECIMAL(5,2),
    "robot_battery_voltage_v" DECIMAL(6,3),
    "controller_battery_pct" DECIMAL(5,2),
    "controller_battery_voltage_v" DECIMAL(6,3),
    "roll_deg" DECIMAL(7,3),
    "pitch_deg" DECIMAL(7,3),
    "yaw_deg" DECIMAL(7,3),
    "communication_quality_pct" DECIMAL(5,2),
    "ai_inference_load_pct" DECIMAL(5,2),
    "latitude" DECIMAL(9,6),
    "longitude" DECIMAL(9,6),
    "altitude_m" DECIMAL(8,2),
    "gps_satellite_count" SMALLINT,
    "ultrasonic_front_cm" DECIMAL(7,2),
    "ultrasonic_left_cm" DECIMAL(7,2),
    "ultrasonic_right_cm" DECIMAL(7,2),
    "ultrasonic_rear_cm" DECIMAL(7,2),

    CONSTRAINT "telemetry_samples_pkey"
        PRIMARY KEY ("id")
);


-- CreateTable
CREATE TABLE "subsystems" (
    "id" UUID NOT NULL,
    "robot_id" UUID,
    "code" VARCHAR(50) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" VARCHAR(200) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_critical" BOOLEAN NOT NULL DEFAULT false,
    "display_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "subsystems_pkey"
        PRIMARY KEY ("id")
);


-- CreateTable
CREATE TABLE "monitor_runs" (
    "id" UUID NOT NULL,
    "status" "monitor_run_status" NOT NULL DEFAULT 'running',
    "error_message" VARCHAR(500),
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(3),

    CONSTRAINT "monitor_runs_pkey"
        PRIMARY KEY ("id")
);


-- CreateTable
CREATE TABLE "subsystem_health_samples" (
    "id" UUID NOT NULL,
    "monitor_run_id" UUID NOT NULL,
    "subsystem_id" UUID NOT NULL,
    "state" "subsystem_health_state" NOT NULL,
    "checked_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_heartbeat_at" TIMESTAMPTZ(3),
    "latency_ms" INTEGER,
    "uptime_seconds" INTEGER,

    CONSTRAINT "subsystem_health_samples_pkey"
        PRIMARY KEY ("id")
);


-- CreateTable
CREATE TABLE "system_events" (
    "id" UUID NOT NULL,
    "subsystem_id" UUID NOT NULL,
    "monitor_run_id" UUID,
    "type" "system_event_type" NOT NULL,
    "title" VARCHAR(150) NOT NULL,
    "description" VARCHAR(500) NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "system_events_pkey"
        PRIMARY KEY ("id")
);


-- CreateIndex
CREATE INDEX "audit_logs_occurred_at_idx"
ON "audit_logs"("occurred_at");

-- CreateIndex
CREATE INDEX "audit_logs_actor_user_id_occurred_at_idx"
ON "audit_logs"("actor_user_id", "occurred_at");

-- CreateIndex
CREATE INDEX "audit_logs_action_occurred_at_idx"
ON "audit_logs"("action", "occurred_at");

-- CreateIndex
CREATE INDEX "audit_logs_target_type_target_id_occurred_at_idx"
ON "audit_logs"("target_type", "target_id", "occurred_at");

-- CreateIndex
CREATE INDEX "audit_logs_client_ip_occurred_at_idx"
ON "audit_logs"("client_ip", "occurred_at");

-- CreateIndex
CREATE INDEX "telemetry_samples_received_at_idx"
ON "telemetry_samples"("received_at");

-- CreateIndex
CREATE UNIQUE INDEX "telemetry_samples_robot_id_observed_at_key"
ON "telemetry_samples"("robot_id", "observed_at");

-- CreateIndex
CREATE UNIQUE INDEX "subsystems_code_key"
ON "subsystems"("code");

-- CreateIndex
CREATE INDEX "subsystems_robot_id_idx"
ON "subsystems"("robot_id");

-- CreateIndex
CREATE INDEX "subsystems_is_active_display_order_idx"
ON "subsystems"("is_active", "display_order");

-- CreateIndex
CREATE INDEX "monitor_runs_started_at_idx"
ON "monitor_runs"("started_at");

-- CreateIndex
CREATE INDEX "monitor_runs_status_completed_at_idx"
ON "monitor_runs"("status", "completed_at");

-- CreateIndex
CREATE INDEX "subsystem_health_samples_subsystem_id_checked_at_idx"
ON "subsystem_health_samples"("subsystem_id", "checked_at");

-- CreateIndex
CREATE INDEX "subsystem_health_samples_checked_at_idx"
ON "subsystem_health_samples"("checked_at");

-- CreateIndex
CREATE UNIQUE INDEX "subsystem_health_samples_monitor_run_id_subsystem_id_key"
ON "subsystem_health_samples"("monitor_run_id", "subsystem_id");

-- CreateIndex
CREATE INDEX "system_events_occurred_at_idx"
ON "system_events"("occurred_at");

-- CreateIndex
CREATE INDEX "system_events_subsystem_id_occurred_at_idx"
ON "system_events"("subsystem_id", "occurred_at");

-- CreateIndex
CREATE INDEX "system_events_type_occurred_at_idx"
ON "system_events"("type", "occurred_at");

-- CreateIndex
CREATE INDEX "system_events_monitor_run_id_idx"
ON "system_events"("monitor_run_id");


-- AddForeignKey
ALTER TABLE "audit_logs"
ADD CONSTRAINT "audit_logs_actor_user_id_fkey"
FOREIGN KEY ("actor_user_id")
REFERENCES "users"("id")
ON DELETE RESTRICT
ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "telemetry_samples"
ADD CONSTRAINT "telemetry_samples_robot_id_fkey"
FOREIGN KEY ("robot_id")
REFERENCES "robots"("id")
ON DELETE RESTRICT
ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subsystems"
ADD CONSTRAINT "subsystems_robot_id_fkey"
FOREIGN KEY ("robot_id")
REFERENCES "robots"("id")
ON DELETE RESTRICT
ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subsystem_health_samples"
ADD CONSTRAINT "subsystem_health_samples_monitor_run_id_fkey"
FOREIGN KEY ("monitor_run_id")
REFERENCES "monitor_runs"("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subsystem_health_samples"
ADD CONSTRAINT "subsystem_health_samples_subsystem_id_fkey"
FOREIGN KEY ("subsystem_id")
REFERENCES "subsystems"("id")
ON DELETE RESTRICT
ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "system_events"
ADD CONSTRAINT "system_events_subsystem_id_fkey"
FOREIGN KEY ("subsystem_id")
REFERENCES "subsystems"("id")
ON DELETE RESTRICT
ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "system_events"
ADD CONSTRAINT "system_events_monitor_run_id_fkey"
FOREIGN KEY ("monitor_run_id")
REFERENCES "monitor_runs"("id")
ON DELETE SET NULL
ON UPDATE CASCADE;


-- AuditLog validation
ALTER TABLE "audit_logs"
ADD CONSTRAINT "audit_logs_actor_consistency_check"
CHECK (
    (
        "actor_kind" = 'user'
        AND "actor_user_id" IS NOT NULL
    )
    OR
    (
        "actor_kind" IN ('system', 'anonymous')
        AND "actor_user_id" IS NULL
    )
),
ADD CONSTRAINT "audit_logs_target_consistency_check"
CHECK (
    (
        "target_type" IS NULL
        AND "target_id" IS NULL
    )
    OR
    (
        "target_type" IS NOT NULL
        AND BTRIM("target_type") <> ''
        AND "target_id" IS NOT NULL
        AND BTRIM("target_id") <> ''
    )
),
ADD CONSTRAINT "audit_logs_target_type_format_check"
CHECK (
    "target_type" IS NULL
    OR "target_type" ~ '^[a-z][a-z0-9_]*$'
),
ADD CONSTRAINT "audit_logs_action_format_check"
CHECK (
    "action" ~ '^[a-z][a-z0-9_]*([.][a-z][a-z0-9_]*)+$'
),
ADD CONSTRAINT "audit_logs_metadata_object_check"
CHECK (
    JSONB_TYPEOF("metadata") = 'object'
);


-- Telemetry validation
ALTER TABLE "telemetry_samples"
ADD CONSTRAINT "telemetry_samples_percent_ranges_check"
CHECK (
    (
        "robot_battery_pct" IS NULL
        OR "robot_battery_pct" BETWEEN 0 AND 100
    )
    AND
    (
        "controller_battery_pct" IS NULL
        OR "controller_battery_pct" BETWEEN 0 AND 100
    )
    AND
    (
        "communication_quality_pct" IS NULL
        OR "communication_quality_pct" BETWEEN 0 AND 100
    )
    AND
    (
        "ai_inference_load_pct" IS NULL
        OR "ai_inference_load_pct" BETWEEN 0 AND 100
    )
),
ADD CONSTRAINT "telemetry_samples_voltage_ranges_check"
CHECK (
    (
        "robot_battery_voltage_v" IS NULL
        OR "robot_battery_voltage_v" >= 0
    )
    AND
    (
        "controller_battery_voltage_v" IS NULL
        OR "controller_battery_voltage_v" >= 0
    )
),
ADD CONSTRAINT "telemetry_samples_gps_coordinates_check"
CHECK (
    (
        "latitude" IS NULL
        AND "longitude" IS NULL
    )
    OR
    (
        "latitude" IS NOT NULL
        AND "longitude" IS NOT NULL
        AND "latitude" BETWEEN -90 AND 90
        AND "longitude" BETWEEN -180 AND 180
    )
),
ADD CONSTRAINT "telemetry_samples_gps_satellite_count_check"
CHECK (
    "gps_satellite_count" IS NULL
    OR "gps_satellite_count" >= 0
),
ADD CONSTRAINT "telemetry_samples_ultrasonic_ranges_check"
CHECK (
    (
        "ultrasonic_front_cm" IS NULL
        OR "ultrasonic_front_cm" >= 0
    )
    AND
    (
        "ultrasonic_left_cm" IS NULL
        OR "ultrasonic_left_cm" >= 0
    )
    AND
    (
        "ultrasonic_right_cm" IS NULL
        OR "ultrasonic_right_cm" >= 0
    )
    AND
    (
        "ultrasonic_rear_cm" IS NULL
        OR "ultrasonic_rear_cm" >= 0
    )
),
ADD CONSTRAINT "telemetry_samples_has_measurement_check"
CHECK (
    "robot_battery_pct" IS NOT NULL
    OR "robot_battery_voltage_v" IS NOT NULL
    OR "controller_battery_pct" IS NOT NULL
    OR "controller_battery_voltage_v" IS NOT NULL
    OR "roll_deg" IS NOT NULL
    OR "pitch_deg" IS NOT NULL
    OR "yaw_deg" IS NOT NULL
    OR "communication_quality_pct" IS NOT NULL
    OR "ai_inference_load_pct" IS NOT NULL
    OR "latitude" IS NOT NULL
    OR "longitude" IS NOT NULL
    OR "altitude_m" IS NOT NULL
    OR "gps_satellite_count" IS NOT NULL
    OR "ultrasonic_front_cm" IS NOT NULL
    OR "ultrasonic_left_cm" IS NOT NULL
    OR "ultrasonic_right_cm" IS NOT NULL
    OR "ultrasonic_rear_cm" IS NOT NULL
);


-- Subsystem validation
ALTER TABLE "subsystems"
ADD CONSTRAINT "subsystems_code_format_check"
CHECK (
    "code" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
),
ADD CONSTRAINT "subsystems_name_not_blank_check"
CHECK (
    BTRIM("name") <> ''
),
ADD CONSTRAINT "subsystems_description_not_blank_check"
CHECK (
    BTRIM("description") <> ''
),
ADD CONSTRAINT "subsystems_display_order_nonnegative_check"
CHECK (
    "display_order" >= 0
);


-- Monitor run validation
ALTER TABLE "monitor_runs"
ADD CONSTRAINT "monitor_runs_completion_consistency_check"
CHECK (
    (
        "status" = 'running'
        AND "completed_at" IS NULL
    )
    OR
    (
        "status" IN ('completed', 'partial', 'failed')
        AND "completed_at" IS NOT NULL
    )
),
ADD CONSTRAINT "monitor_runs_time_order_check"
CHECK (
    "completed_at" IS NULL
    OR "completed_at" >= "started_at"
),
ADD CONSTRAINT "monitor_runs_error_message_not_blank_check"
CHECK (
    "error_message" IS NULL
    OR BTRIM("error_message") <> ''
);


-- Health sample validation
ALTER TABLE "subsystem_health_samples"
ADD CONSTRAINT "subsystem_health_samples_latency_nonnegative_check"
CHECK (
    "latency_ms" IS NULL
    OR "latency_ms" >= 0
),
ADD CONSTRAINT "subsystem_health_samples_uptime_nonnegative_check"
CHECK (
    "uptime_seconds" IS NULL
    OR "uptime_seconds" >= 0
);


-- System event validation
ALTER TABLE "system_events"
ADD CONSTRAINT "system_events_title_not_blank_check"
CHECK (
    BTRIM("title") <> ''
),
ADD CONSTRAINT "system_events_description_not_blank_check"
CHECK (
    BTRIM("description") <> ''
);


-- Make audit_logs append-only
CREATE FUNCTION "reject_audit_log_mutation"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $audit$
BEGIN
    RAISE EXCEPTION
        'audit_logs is append-only; % is not allowed',
        TG_OP;

    RETURN NULL;
END;
$audit$;

CREATE TRIGGER "audit_logs_reject_update_delete"
BEFORE UPDATE OR DELETE
ON "audit_logs"
FOR EACH ROW
EXECUTE FUNCTION "reject_audit_log_mutation"();

CREATE TRIGGER "audit_logs_reject_truncate"
BEFORE TRUNCATE
ON "audit_logs"
FOR EACH STATEMENT
EXECUTE FUNCTION "reject_audit_log_mutation"();