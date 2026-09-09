-- CreateTable
CREATE TABLE "tags" (
    "id" UUID NOT NULL,
    "key" VARCHAR(50) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "tags_pkey"
        PRIMARY KEY ("id"),

    CONSTRAINT "tags_key_format_check"
        CHECK ("key" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),

    CONSTRAINT "tags_name_not_blank_check"
        CHECK (BTRIM("name") <> '')
);

-- CreateTable
CREATE TABLE "alert_tags" (
    "alert_id" UUID NOT NULL,
    "tag_id" UUID NOT NULL,
    "assigned_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "alert_tags_pkey"
        PRIMARY KEY ("alert_id", "tag_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "tags_key_key"
ON "tags"("key");

-- CreateIndex
CREATE INDEX "alert_tags_tag_id_idx"
ON "alert_tags"("tag_id");

-- AddForeignKey
ALTER TABLE "alert_tags"
ADD CONSTRAINT "alert_tags_alert_id_fkey"
FOREIGN KEY ("alert_id")
REFERENCES "alerts"("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alert_tags"
ADD CONSTRAINT "alert_tags_tag_id_fkey"
FOREIGN KEY ("tag_id")
REFERENCES "tags"("id")
ON DELETE RESTRICT
ON UPDATE CASCADE;