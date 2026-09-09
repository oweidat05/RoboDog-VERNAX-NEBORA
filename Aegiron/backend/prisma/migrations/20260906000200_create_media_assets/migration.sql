-- AlterTable
ALTER TABLE "detections"
ADD COLUMN "source_frame_id" UUID;

-- CreateTable
CREATE TABLE "media_assets" (
    "id" UUID NOT NULL,
    "camera_id" UUID NOT NULL,
    "storage_key" VARCHAR(500) NOT NULL,
    "mime_type" VARCHAR(100) NOT NULL,
    "byte_size" INTEGER NOT NULL,
    "width_px" INTEGER,
    "height_px" INTEGER,
    "captured_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "media_assets_pkey"
        PRIMARY KEY ("id"),

    CONSTRAINT "media_assets_byte_size_positive_check"
        CHECK ("byte_size" > 0),

    CONSTRAINT "media_assets_dimensions_consistency_check"
        CHECK (
            ("width_px" IS NULL AND "height_px" IS NULL)
            OR
            ("width_px" > 0 AND "height_px" > 0)
        ),

    CONSTRAINT "media_assets_mime_type_image_check"
        CHECK ("mime_type" LIKE 'image/%')
);

-- CreateIndex
CREATE UNIQUE INDEX "media_assets_storage_key_key"
ON "media_assets"("storage_key");

-- CreateIndex
CREATE INDEX "media_assets_camera_id_captured_at_idx"
ON "media_assets"("camera_id", "captured_at");

-- CreateIndex
CREATE INDEX "detections_source_frame_id_idx"
ON "detections"("source_frame_id");

-- AddForeignKey
ALTER TABLE "detections"
ADD CONSTRAINT "detections_source_frame_id_fkey"
FOREIGN KEY ("source_frame_id")
REFERENCES "media_assets"("id")
ON DELETE RESTRICT
ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media_assets"
ADD CONSTRAINT "media_assets_camera_id_fkey"
FOREIGN KEY ("camera_id")
REFERENCES "cameras"("id")
ON DELETE RESTRICT
ON UPDATE CASCADE;