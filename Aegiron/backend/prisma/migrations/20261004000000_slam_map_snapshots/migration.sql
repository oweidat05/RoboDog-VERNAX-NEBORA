CREATE TABLE "slam_map_snapshots" (
    "id" UUID NOT NULL,
    "robot_id" UUID NOT NULL,
    "message_id" VARCHAR(128) NOT NULL,
    "observed_at" TIMESTAMPTZ(3) NOT NULL,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "frame_id" VARCHAR(100) NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "resolution_m" DOUBLE PRECISION NOT NULL,
    "origin_x_m" DOUBLE PRECISION NOT NULL,
    "origin_y_m" DOUBLE PRECISION NOT NULL,
    "origin_yaw_rad" DOUBLE PRECISION NOT NULL,
    "cells_bytes" BYTEA NOT NULL,
    "robot_x_m" DOUBLE PRECISION,
    "robot_y_m" DOUBLE PRECISION,
    "robot_yaw_rad" DOUBLE PRECISION,
    "content_hash" CHAR(64) NOT NULL,
    CONSTRAINT "slam_map_snapshots_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "slam_map_snapshots_robot_id_message_id_key"
    ON "slam_map_snapshots"("robot_id", "message_id");
CREATE INDEX "slam_map_snapshots_robot_id_observed_at_received_at_idx"
    ON "slam_map_snapshots"("robot_id", "observed_at" DESC, "received_at" DESC);
ALTER TABLE "slam_map_snapshots" ADD CONSTRAINT "slam_map_snapshots_robot_id_fkey"
    FOREIGN KEY ("robot_id") REFERENCES "robots"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
