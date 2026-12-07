/**
 * Job search: a period of looking for a job (API `JobSearches`). Every
 * application belongs to one; the apps show the current search (`endedAt`
 * null) and keep past ones for statistics.
 */

/** How a search ended. Same values as the Prisma `JobSearchOutcome` enum. */
export const JobSearchOutcome = {
  /** Found a job. */
  OFFER: "OFFER",
  /** Taking a break. */
  PAUSED: "PAUSED",
  /** Stopped looking. */
  STOPPED: "STOPPED",
} as const;

export type JobSearchOutcome =
  (typeof JobSearchOutcome)[keyof typeof JobSearchOutcome];

export interface JobSearch {
  id: string;
  /** Optional label; "" when not set. */
  name: string;
  /** ISO date-time. */
  startedAt: string;
  /** ISO date-time; null for the current search. */
  endedAt: string | null;
  outcome: JobSearchOutcome | null;
  /** Applications in it, archived ones included. */
  applicationCount: number;
}

/**
 * Stands for the user's current search where an id is expected, e.g. moving
 * an application (`jobSearchId: "current"`). The API resolves it, so it's
 * right even when the client missed a search started elsewhere.
 */
export const CURRENT_JOB_SEARCH = "current";

/** Which applications a list returns: the current search, every search, or one by id. */
export type JobSearchScope = "current" | "all" | (string & {});
