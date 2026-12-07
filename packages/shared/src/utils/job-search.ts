import type { JobSearch } from "../types/job-search";

/** Texts for job searches, shared by the web app and the extension. */

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

/** "15 Sep 2026 – 4 Dec 2026", or "since 15 Sep 2026" for the current search. */
export const searchPeriod = (search: JobSearch) =>
  search.endedAt
    ? `${formatDate(search.startedAt)} – ${formatDate(search.endedAt)}`
    : `since ${formatDate(search.startedAt)}`;

/** What a search is called in the UI: its name, or its period. */
export const searchTitle = (search: JobSearch) =>
  search.name || (search.endedAt ? searchPeriod(search) : `Job search ${searchPeriod(search)}`);
