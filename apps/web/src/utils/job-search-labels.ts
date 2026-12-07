import type { JobSearch, JobSearchOutcome } from "@apply-radar/shared";

/** Texts for job searches in the UI. */

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

export const OUTCOME_LABELS: Record<JobSearchOutcome, string> = {
  OFFER: "Got an offer",
  PAUSED: "Taking a break",
  STOPPED: "Stopped looking",
};

export const plural = (count: number) => `${count} application${count === 1 ? "" : "s"}`;

/** "15 Sep 2026 – 4 Dec 2026", or "since 15 Sep 2026" for the current search. */
export const searchPeriod = (search: JobSearch) =>
  search.endedAt
    ? `${formatDate(search.startedAt)} – ${formatDate(search.endedAt)}`
    : `since ${formatDate(search.startedAt)}`;

/** What a search is called in the UI: its name, or its period. */
export const searchTitle = (search: JobSearch) =>
  search.name || (search.endedAt ? searchPeriod(search) : `Job search ${searchPeriod(search)}`);
