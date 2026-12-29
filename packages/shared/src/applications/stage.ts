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

/**
 * The furthest stage an application got to: what the API says (it knows the
 * status history), its current status, and Interview if it has interviews
 * saved. The same rule as the API's.
 */
export const furthestStage = (app: StageInput): ReachedStatus => {
  let best: ReachedStatus =
    (app.interviewCount ?? app.interviews?.length ?? 0) > 0
      ? ApplicationStatus.INTERVIEW
      : ApplicationStatus.PENDING;
  for (const s of [app.status, app.reachedStatus]) {
    if (isStage(s) && RANK[s] > RANK[best]) best = s;
  }
  return best;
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
 * For an edit made on the device (before the API answers, or with no API):
 * the new version keeps the furthest stage the old one got to, so moving an
 * application to Rejected doesn't move its dot to the radar's edge.
 */
export const keepFurthestStage = (
  before: Application,
  after: Application,
): Application => {
  const reached = furthestStage({
    ...after,
    reachedStatus: furthestStage(before),
  });
  return reached === ApplicationStatus.PENDING && !after.reachedStatus
    ? after
    : { ...after, reachedStatus: reached };
};
