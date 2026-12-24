-- AlterTable
ALTER TABLE "ai_jobs" ADD COLUMN     "output" JSONB;

-- AlterTable
ALTER TABLE "artifacts" ADD COLUMN     "label" TEXT NOT NULL DEFAULT 'file';
