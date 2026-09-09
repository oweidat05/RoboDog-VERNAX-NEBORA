-- CreateEnum
CREATE TYPE "review_decision" AS ENUM (
    'verified',
    'false_positive'
);

-- CreateTable
CREATE TABLE "reviews" (
    "id" UUID NOT NULL,
    "alert_id" UUID NOT NULL,
    "reviewer_id" UUID NOT NULL,
    "decision" "review_decision",
    "notes" VARCHAR(500),
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(3),
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "reviews_pkey"
        PRIMARY KEY ("id"),

    CONSTRAINT "reviews_completion_consistency_check"
        CHECK (
            (
                "decision" IS NULL
                AND "completed_at" IS NULL
            )
            OR
            (
                "decision" IS NOT NULL
                AND "completed_at" IS NOT NULL
            )
        )
);

-- CreateIndex
CREATE INDEX "reviews_alert_id_started_at_idx"
ON "reviews"("alert_id", "started_at");

-- CreateIndex
CREATE INDEX "reviews_reviewer_id_started_at_idx"
ON "reviews"("reviewer_id", "started_at");

-- CreatePartialUniqueIndex
CREATE UNIQUE INDEX "reviews_one_open_per_alert_key"
ON "reviews"("alert_id")
WHERE ("completed_at" IS NULL);

-- AddForeignKey
ALTER TABLE "reviews"
ADD CONSTRAINT "reviews_alert_id_fkey"
FOREIGN KEY ("alert_id")
REFERENCES "alerts"("id")
ON DELETE RESTRICT
ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviews"
ADD CONSTRAINT "reviews_reviewer_id_fkey"
FOREIGN KEY ("reviewer_id")
REFERENCES "users"("id")
ON DELETE RESTRICT
ON UPDATE CASCADE;