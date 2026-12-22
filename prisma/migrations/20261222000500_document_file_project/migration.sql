-- AlterTable
ALTER TABLE "document_file" ADD COLUMN     "is_ai_generated" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "project_id" UUID;

-- CreateIndex
CREATE INDEX "document_file_project_id_idx" ON "document_file"("project_id");

-- AddForeignKey
ALTER TABLE "document_file" ADD CONSTRAINT "document_file_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "document_project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

