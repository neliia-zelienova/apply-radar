-- Status history for statistics (e.g. days until the first reply).
-- One row when an application is created (from_status NULL) and one per status
-- change. No backfill: for existing applications the history is unknown.

-- CreateTable
CREATE TABLE "application_status_changes" (
    "id" TEXT NOT NULL,
    "application_id" TEXT NOT NULL,
    "from_status" "ApplicationStatus",
    "to_status" "ApplicationStatus" NOT NULL,
    "changed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "application_status_changes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "application_status_changes_application_id_changed_at_idx" ON "application_status_changes"("application_id", "changed_at");

-- AddForeignKey
ALTER TABLE "application_status_changes" ADD CONSTRAINT "application_status_changes_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;
