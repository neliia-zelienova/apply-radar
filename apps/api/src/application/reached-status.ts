type Status = 'PENDING' | 'INTERVIEW' | 'OFFERED' | 'REJECTED';

/** The stage an application counts at: never Rejected. */
export type ReachedStatus = Exclude<Status, 'REJECTED'>;

const RANK: Record<ReachedStatus, number> = {
  PENDING: 0,
  INTERVIEW: 1,
  OFFERED: 2,
};

const max = (a: ReachedStatus, b: ReachedStatus) => (RANK[b] > RANK[a] ? b : a);

/**
 * The stage an application counts at, for the radar's rings and for
 * "interviews" and "offers" in shared pictures:
 * - not rejected: its status now (moving back fixes a mistake);
 * - rejected: the stage it was rejected from (the latest rejection's
 *   fromStatus, or the change before it: older rows have no fromStatus), so
 *   a rejection after an interview stays an interview, but an Offered set by
 *   mistake and moved back doesn't count once rejected;
 * - either way, Interview if it has interviews saved (older data, imports).
 *
 * `history` must be oldest first.
 */
export const reachedStatus = (
  status: Status,
  history: readonly { toStatus: Status; fromStatus?: Status | null }[],
  interviewCount: number,
): ReachedStatus => {
  const floor: ReachedStatus = interviewCount > 0 ? 'INTERVIEW' : 'PENDING';
  if (status !== 'REJECTED') return max(floor, status);
  let at = -1;
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].toStatus === 'REJECTED') {
      at = i;
      break;
    }
  }
  // No rejection row (rejected before the history existed): where it was last.
  const from =
    at === -1
      ? history.at(-1)?.toStatus
      : (history[at].fromStatus ?? history[at - 1]?.toStatus);
  return from && from !== 'REJECTED' ? max(floor, from) : floor;
};
