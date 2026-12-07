-- Job searches: periods of looking for a job. Every application belongs to one;
-- the apps show the current search (ended_at NULL) and keep past ones.
-- applications.job_search_id stays nullable so the API version running during
-- the deploy (and older extension builds) keep working; the API always sets it.
-- CreateEnum
CREATE TYPE "JobSearchOutcome" AS ENUM ('OFFER', 'PAUSED', 'STOPPED');

-- AlterTable
ALTER TABLE "applications" ADD COLUMN     "job_search_id" TEXT;

-- CreateTable
CREATE TABLE "job_searches" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT '',
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ended_at" TIMESTAMP(3),
    "outcome" "JobSearchOutcome",
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "job_searches_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "job_searches_user_id_started_at_idx" ON "job_searches"("user_id", "started_at");

-- CreateIndex
CREATE UNIQUE INDEX "job_searches_one_current_per_user" ON "job_searches"("user_id") WHERE (ended_at IS NULL);

-- CreateIndex
CREATE INDEX "applications_job_search_id_idx" ON "applications"("job_search_id");

-- AddForeignKey
ALTER TABLE "job_searches" ADD CONSTRAINT "job_searches_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "applications" ADD CONSTRAINT "applications_job_search_id_fkey" FOREIGN KEY ("job_search_id") REFERENCES "job_searches"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Backfill: one current search per existing user, starting at their oldest
-- application (or when they signed up, if earlier or they have none), and all
-- their applications in it. Nobody sees a change.
INSERT INTO "job_searches" ("id", "user_id", "started_at", "updated_at")
SELECT gen_random_uuid()::text, u."id", LEAST(u."created_at", MIN(a."created_at")), CURRENT_TIMESTAMP
FROM "users" u
LEFT JOIN "user_applications" ua ON ua."user_id" = u."id"
LEFT JOIN "applications" a ON a."id" = ua."application_id"
GROUP BY u."id", u."created_at";

UPDATE "applications" a
SET "job_search_id" = js."id"
FROM "user_applications" ua
JOIN "job_searches" js ON js."user_id" = ua."user_id"
WHERE ua."application_id" = a."id";
