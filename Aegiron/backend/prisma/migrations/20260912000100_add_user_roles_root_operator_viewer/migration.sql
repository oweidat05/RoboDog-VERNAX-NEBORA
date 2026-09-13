-- AlterEnum
ALTER TYPE "user_role" ADD VALUE IF NOT EXISTS 'root';
ALTER TYPE "user_role" ADD VALUE IF NOT EXISTS 'operator';
ALTER TYPE "user_role" ADD VALUE IF NOT EXISTS 'viewer';

-- AlterTable
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "must_change_password" BOOLEAN NOT NULL DEFAULT false;
