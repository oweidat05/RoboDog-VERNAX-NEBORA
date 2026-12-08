-- Nullable additions preserve every existing telemetry message.
ALTER TABLE "telemetry_samples"
  ADD COLUMN "robot_current_mode" VARCHAR(50),
  ADD COLUMN "robot_temperature_c" DECIMAL(6, 2),
  ADD COLUMN "ai_inference_engine" VARCHAR(100),
  ADD COLUMN "ai_processing_time_ms" DECIMAL(10, 3),
  ADD COLUMN "ai_objects_detected" INTEGER;
