-- Additive only. Admin "document types": word/page limits and a template link.
ALTER TABLE "document_type" ADD COLUMN "word_limit" INTEGER;
ALTER TABLE "document_type" ADD COLUMN "page_limit" INTEGER;
ALTER TABLE "document_type" ADD COLUMN "template_url" TEXT;
