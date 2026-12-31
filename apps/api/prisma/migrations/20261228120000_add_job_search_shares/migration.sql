-- Public links to a picture of a job search's radar (Share in the web app).
-- Each row keeps the snapshot the picture is drawn from: counts and each
-- application's status and age, plus an optional display name and offer
-- company. Stopping a share sets revoked_at; rows go with their search.
-- CreateTable
CREATE TABLE "job_search_shares" (
    "id" TEXT NOT NULL,
    "job_search_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMP(3),

    CONSTRAINT "job_search_shares_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "job_search_shares_code_key" ON "job_search_shares"("code");

-- CreateIndex
CREATE INDEX "job_search_shares_job_search_id_created_at_idx" ON "job_search_shares"("job_search_id", "created_at");

-- AddForeignKey
ALTER TABLE "job_search_shares" ADD CONSTRAINT "job_search_shares_job_search_id_fkey" FOREIGN KEY ("job_search_id") REFERENCES "job_searches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

