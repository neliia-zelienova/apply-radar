import {
  ApplicationStatus,
  type Application,
  type ReachedStatus,
} from "../types/application";

const RANK: Record<ReachedStatus, number> = {
  [ApplicationStatus.PENDING]: 0,
  [ApplicationStatus.INTERVIEW]: 1,
  [ApplicationStatus.OFFERED]: 2,
};

const isStage = (value: unknown): value is ReachedStatus =>
  typeof value === "string" && value in RANK;

type StageInput = Pick<
  Application,
  "status" | "reachedStatus" | "interviewCount" | "interviews"
>;

const hasInterviews = (app: StageInput) =>
  Math.max(app.interviewCount ?? 0, app.interviews?.length ?? 0) > 0;

/** Its status now (never Rejected here), or Interview if it has interviews saved. */
const ownStage = (app: StageInput): ReachedStatus => {
  const floor = hasInterviews(app)
    ? ApplicationStatus.INTERVIEW
    : ApplicationStatus.PENDING;
  return isStage(app.status) && RANK[app.status] > RANK[floor]
    ? app.status
    : floor;
};

/**
 * The stage an application counts at: what the API says (for a rejection,
 * the stage it was rejected from), its current status, and Interview if it
 * has interviews saved. The same rule as the API's reachedStatus.
 */
export const furthestStage = (app: StageInput): ReachedStatus => {
  const own = ownStage(app);
  return isStage(app.reachedStatus) && RANK[app.reachedStatus] > RANK[own]
    ? app.reachedStatus
    : own;
};

/**
 * The radar ring an application sits on: its status's own ring, except that
 * a rejected application stays on the furthest stage it got to (rejected
 * after an interview: the interview ring). Rejected straight after applying
 * keeps the outer, rejected ring.
 */
export const radarRing = (app: StageInput): ApplicationStatus => {
  if (app.status !== ApplicationStatus.REJECTED) return app.status;
  const stage = furthestStage(app);
  return stage === ApplicationStatus.PENDING
    ? ApplicationStatus.REJECTED
    : stage;
};

/**
 * For an edit made on the device (before the API answers, or with no API),
 * the API's rule: moving to Rejected keeps the stage it was rejected from (so
 * its dot doesn't jump to the radar's edge); staying rejected keeps what it
 * had; anything else counts at its own stage.
 */
export const keepFurthestStage = (
  before: Application,
  after: Application,
): Application => {
  const reached =
    after.status !== ApplicationStatus.REJECTED
      ? ownStage(after)
      : before.status === ApplicationStatus.REJECTED
        ? furthestStage({ ...after, reachedStatus: furthestStage(before) })
        : furthestStage({ ...after, reachedStatus: ownStage(before) });
  return reached === ApplicationStatus.PENDING && !after.reachedStatus
    ? after
    : { ...after, reachedStatus: reached };
};
