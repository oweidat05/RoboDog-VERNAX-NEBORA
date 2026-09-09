-- CreateTable
CREATE TABLE "detections" (
    "id" UUID NOT NULL,
    "public_id" VARCHAR(50) NOT NULL,
    "camera_id" UUID NOT NULL,
    "ai_model_version_id" UUID NOT NULL,
    "object_type" VARCHAR(100) NOT NULL,
    "confidence" DECIMAL(5,4) NOT NULL,
    "detected_at" TIMESTAMPTZ(3) NOT NULL,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "latitude" DECIMAL(9,6),
    "longitude" DECIMAL(9,6),
    "altitude_m" DECIMAL(8,2),
    "gps_observed_at" TIMESTAMPTZ(3),

    CONSTRAINT "detections_pkey"
        PRIMARY KEY ("id"),

    CONSTRAINT "detections_confidence_range_check"
        CHECK ("confidence" BETWEEN 0 AND 1),

    CONSTRAINT "detections_latitude_range_check"
        CHECK (
            "latitude" IS NULL
            OR "latitude" BETWEEN -90 AND 90
        ),

    CONSTRAINT "detections_longitude_range_check"
        CHECK (
            "longitude" IS NULL
            OR "longitude" BETWEEN -180 AND 180
        ),

    CONSTRAINT "detections_gps_consistency_check"
        CHECK (
            (
                "latitude" IS NULL
                AND "longitude" IS NULL
                AND "gps_observed_at" IS NULL
            )
            OR
            (
                "latitude" IS NOT NULL
                AND "longitude" IS NOT NULL
                AND "gps_observed_at" IS NOT NULL
            )
        )
);

-- CreateIndex
CREATE UNIQUE INDEX "detections_public_id_key"
ON "detections"("public_id");

-- CreateIndex
CREATE INDEX "detections_detected_at_idx"
ON "detections"("detected_at");

-- CreateIndex
CREATE INDEX "detections_camera_id_detected_at_idx"
ON "detections"("camera_id", "detected_at");

-- CreateIndex
CREATE INDEX "detections_ai_model_version_id_idx"
ON "detections"("ai_model_version_id");

-- AddForeignKey
ALTER TABLE "detections"
ADD CONSTRAINT "detections_camera_id_fkey"
FOREIGN KEY ("camera_id")
REFERENCES "cameras"("id")
ON DELETE RESTRICT
ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "detections"
ADD CONSTRAINT "detections_ai_model_version_id_fkey"
FOREIGN KEY ("ai_model_version_id")
REFERENCES "ai_model_versions"("id")
ON DELETE RESTRICT
ON UPDATE CASCADE;