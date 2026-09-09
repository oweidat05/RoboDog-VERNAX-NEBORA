-- CreateTable
CREATE TABLE "ai_model_versions" (
    "id" UUID NOT NULL,
    "model_name" VARCHAR(100) NOT NULL,
    "version" VARCHAR(50) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_model_versions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ai_model_versions_model_name_version_key"
ON "ai_model_versions"("model_name", "version");