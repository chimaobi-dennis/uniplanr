-- The advisor workspace shows where each student is in the journey. It was an in-memory field.
ALTER TABLE "advisor_assignment" ADD COLUMN "milestone" TEXT NOT NULL DEFAULT 'intake';
ALTER TABLE "advisor_assignment" ADD CONSTRAINT "advisor_assignment_milestone_check" CHECK ("milestone" IN ('intake', 'documents', 'applications', 'decisions', 'visa'));
