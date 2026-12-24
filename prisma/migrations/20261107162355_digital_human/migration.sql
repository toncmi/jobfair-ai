-- AlterTable
ALTER TABLE "ai_jobs" ADD COLUMN     "download_token_hash" TEXT,
ADD COLUMN     "external_id" TEXT;

-- AlterTable
ALTER TABLE "avatar_presets" ADD COLUMN     "voice_id" TEXT NOT NULL DEFAULT '';

-- CreateIndex
CREATE UNIQUE INDEX "ai_jobs_download_token_hash_key" ON "ai_jobs"("download_token_hash");
