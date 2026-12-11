-- Count runtime fields as measurements even when the sample has no legacy readings.
ALTER TABLE "telemetry_samples"
DROP CONSTRAINT "telemetry_samples_has_measurement_check",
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
    OR "robot_current_mode" IS NOT NULL
    OR "robot_temperature_c" IS NOT NULL
    OR "ai_inference_engine" IS NOT NULL
    OR "ai_processing_time_ms" IS NOT NULL
    OR "ai_objects_detected" IS NOT NULL
);
