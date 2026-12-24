-- AlterTable
ALTER TABLE "career_categories" ADD COLUMN     "emerging" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "image_path" TEXT,
ADD COLUMN     "tagline" TEXT;

