/*
  Warnings:

  - A unique constraint covering the columns `[subsystem_id,checked_at]` on the table `subsystem_health_samples` will be added. If there are existing duplicate values, this will fail.

*/
-- DropIndex
DROP INDEX "subsystem_health_samples_subsystem_id_checked_at_idx";

-- CreateIndex
CREATE UNIQUE INDEX "subsystem_health_samples_subsystem_id_checked_at_key" ON "subsystem_health_samples"("subsystem_id", "checked_at");
