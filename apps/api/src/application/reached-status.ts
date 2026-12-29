type Status = 'PENDING' | 'INTERVIEW' | 'OFFERED' | 'REJECTED';

/** The furthest stage an application got to: never Rejected. */
export type ReachedStatus = Exclude<Status, 'REJECTED'>;

const RANK: Record<ReachedStatus, number> = {
  PENDING: 0,
  INTERVIEW: 1,
  OFFERED: 2,
};

/**
 * The furthest stage an application got to, from its current status, its
 * status history (both sides of each change: data from before the history
 * existed has only a "from Interview to Rejected" row) and its interviews: an application rejected after an
 * interview reached Interview; one with interviews saved reached Interview
 * even if its status never said so (older data, imports). Used for the
 * radar's rings and for "interviews" in shared pictures.
 */
export const reachedStatus = (
  status: Status,
  history: readonly { toStatus: Status; fromStatus?: Status | null }[],
  interviewCount: number,
): ReachedStatus => {
  let best: ReachedStatus = interviewCount > 0 ? 'INTERVIEW' : 'PENDING';
  const seen = [status, ...history.flatMap((h) => [h.toStatus, h.fromStatus])];
  for (const s of seen) {
    if (s && s !== 'REJECTED' && RANK[s] > RANK[best]) best = s;
  }
  return best;
};
