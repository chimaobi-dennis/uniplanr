-- DropIndex
DROP INDEX "university_university_code_idx";

-- AlterTable
ALTER TABLE "scholarship" ADD COLUMN     "funder_mission" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "university_university_code_key" ON "university"("university_code");

