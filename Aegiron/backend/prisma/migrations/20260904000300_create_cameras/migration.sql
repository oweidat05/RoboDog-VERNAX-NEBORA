-- CreateTable
CREATE TABLE "cameras" (
    "id" UUID NOT NULL,
    "robot_id" UUID NOT NULL,
    "code" VARCHAR(50) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "cameras_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "cameras_code_key" ON "cameras"("code");

-- CreateIndex
CREATE INDEX "cameras_robot_id_idx" ON "cameras"("robot_id");

-- AddForeignKey
ALTER TABLE "cameras"
ADD CONSTRAINT "cameras_robot_id_fkey"
FOREIGN KEY ("robot_id")
REFERENCES "robots"("id")
ON DELETE RESTRICT
ON UPDATE CASCADE;