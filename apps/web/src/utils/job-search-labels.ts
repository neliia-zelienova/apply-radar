import type { JobSearchOutcome } from "@apply-radar/shared";

/** Texts for job searches in the UI. */

export const OUTCOME_LABELS: Record<JobSearchOutcome, string> = {
  OFFER: "Got an offer",
  PAUSED: "Taking a break",
  STOPPED: "Stopped looking",
};

export const plural = (count: number) => `${count} application${count === 1 ? "" : "s"}`;

// Shared with the extension.
export { searchPeriod, searchTitle } from "@apply-radar/shared";
