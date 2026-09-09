-- CreateEnum
CREATE TYPE "alert_status" AS ENUM (
    'pending',
    'under_review',
    'verified',
    'false_positive'
);

-- CreateEnum
CREATE TYPE "alert_severity" AS ENUM (
    'critical',
    'warning',
    'caution'
);

-- AlterTable
ALTER TABLE "detections"
ADD COLUMN "alert_id" UUID,
ADD COLUMN "is_primary" BOOLEAN NOT NULL DEFAULT false;

-- AddCheckConstraint
ALTER TABLE "detections"
ADD CONSTRAINT "detections_primary_requires_alert_check"
CHECK (
    "alert_id" IS NOT NULL
    OR "is_primary" = false
);

-- CreateTable
CREATE TABLE "alerts" (
    "id" UUID NOT NULL,
    "public_id" VARCHAR(50) NOT NULL,
    "status" "alert_status" NOT NULL DEFAULT 'pending',
    "severity" "alert_severity" NOT NULL,
    "read_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "alerts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "alerts_public_id_key"
ON "alerts"("public_id");

-- CreateIndex
CREATE INDEX "alerts_status_created_at_idx"
ON "alerts"("status", "created_at");

-- CreateIndex
CREATE INDEX "alerts_read_at_created_at_idx"
ON "alerts"("read_at", "created_at");

-- CreateIndex
CREATE INDEX "alerts_created_at_idx"
ON "alerts"("created_at");

-- CreateIndex
CREATE INDEX "detections_alert_id_idx"
ON "detections"("alert_id");

-- CreatePartialUniqueIndex
CREATE UNIQUE INDEX "detections_one_primary_per_alert_key"
ON "detections"("alert_id")
WHERE ("is_primary" = true);

-- AddForeignKey
ALTER TABLE "detections"
ADD CONSTRAINT "detections_alert_id_fkey"
FOREIGN KEY ("alert_id")
REFERENCES "alerts"("id")
ON DELETE RESTRICT
ON UPDATE CASCADE;