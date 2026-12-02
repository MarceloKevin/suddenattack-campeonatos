-- AlterTable
ALTER TABLE "users" ADD COLUMN     "headshots" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "kd_ratio" DECIMAL(5,2) NOT NULL DEFAULT 0,
ADD COLUMN     "mvps" INTEGER NOT NULL DEFAULT 0;

-- CHECK constraints
ALTER TABLE "users" ADD CONSTRAINT "users_manual_stats_check"
  CHECK (kd_ratio >= 0 AND headshots >= 0 AND mvps >= 0);
