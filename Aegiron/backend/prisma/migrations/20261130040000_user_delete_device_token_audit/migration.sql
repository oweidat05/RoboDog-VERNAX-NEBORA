ALTER TABLE "users"
  ADD COLUMN "deleted_at" TIMESTAMPTZ(3);

CREATE INDEX "users_deleted_at_idx" ON "users"("deleted_at");

ALTER TABLE "robots"
  ADD COLUMN "device_token_hash" CHAR(64);

ALTER TABLE "audit_logs"
  DROP CONSTRAINT IF EXISTS "audit_logs_actor_user_id_fkey";

ALTER TABLE "audit_logs"
  ADD CONSTRAINT "audit_logs_actor_user_id_fkey"
  FOREIGN KEY ("actor_user_id") REFERENCES "users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "reviews"
  ALTER COLUMN "reviewer_id" DROP NOT NULL;

ALTER TABLE "reviews"
  DROP CONSTRAINT IF EXISTS "reviews_reviewer_id_fkey";

ALTER TABLE "reviews"
  ADD CONSTRAINT "reviews_reviewer_id_fkey"
  FOREIGN KEY ("reviewer_id") REFERENCES "users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "user_deletion_holds" (
  "id" UUID NOT NULL,
  "original_user_id" UUID NOT NULL,
  "original_username" VARCHAR(50) NOT NULL,
  "original_role" VARCHAR(20) NOT NULL,
  "deleted_by_user_id" UUID,
  "deleted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "purge_at" TIMESTAMPTZ(3) NOT NULL,
  "purged_at" TIMESTAMPTZ(3),

  CONSTRAINT "user_deletion_holds_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "user_deletion_holds_purge_at_purged_at_idx"
  ON "user_deletion_holds"("purge_at", "purged_at");
