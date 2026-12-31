import { createHash } from 'node:crypto';
import { reachedStatus } from '../application/reached-status';

/*
 * What a shared radar shows. Built on the server from the user's data, then
 * stored with the share and drawn from there, so a public link can only ever
 * show these fields: counts, each blip's status and age, and the two things
 * the user chose to add (a display name, the offer's company).
 * Never in here: company names (unless chosen for the offer), positions,
 * links, summaries, notes, interviews or ids.
 */

export type ShareStatus = 'PENDING' | 'INTERVIEW' | 'OFFERED' | 'REJECTED';
export type ShareOutcome = 'OFFER' | 'PAUSED' | 'STOPPED';
export type ShareTheme = 'light' | 'dark';

export const SHARE_THEMES: readonly ShareTheme[] = ['light', 'dark'];

/** Longest display name and offer company kept (longer ones are cut). */
export const DISPLAY_NAME_MAX = 40;
export const OFFER_COMPANY_MAX = 60;

export interface ShareSnapshot {
  /** Format version, for snapshots stored by older code. */
  v: 1;
  theme: ShareTheme;
  /** "Now" for the picture: when the search ended, or when it was shared. */
  asOf: string;
  /** How long the search ran until asOf, in whole days (at least 1). */
  days: number;
  ended: boolean;
  outcome: ShareOutcome | null;
  applications: number;
  /** Applications that reached an interview (or an offer), rejected ones included. */
  interviews: number;
  /** Applications that reached an offer. */
  offers: number;
  /** One per application on the radar. */
  blips: ShareBlip[];
  displayName: string | null;
  offerCompany: string | null;
}

export interface ShareBlip {
  s: ShareStatus;
  /** Days since applying, at asOf. */
  d: number;
  /**
   * Rejected after an interview or an offer: that stage's ring (the dot stays
   * red). Absent otherwise.
   */
  r?: 'INTERVIEW' | 'OFFERED';
}

export interface SnapshotSearch {
  startedAt: Date;
  endedAt: Date | null;
  outcome: ShareOutcome | null;
}

export interface SnapshotApplication {
  id: string;
  /** The company. Used only when the user chose to name the offer's company. */
  name: string;
  status: ShareStatus;
  createdAt: Date;
  archived: boolean;
  statusChanges: {
    toStatus: ShareStatus;
    /** Absent in tests; null for the first row. */
    fromStatus?: ShareStatus | null;
    changedAt: Date;
  }[];
  /** Interviews saved for it. */
  interviewCount: number;
}

export interface ShareOptions {
  theme: ShareTheme;
  displayName?: string | null;
  showOfferCompany?: boolean;
}

const DAY_MS = 86_400_000;

/**
 * Characters dropped from shown text: control characters, zero-width and
 * text-direction marks, and what XML can't hold (U+FFFE, U+FFFF, half of a
 * surrogate pair), which would make the picture fail to draw.
 * The web app's share dialog has a copy (cleanName): change both together.
 */
const UNSHOWN =
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;

/** Trims, collapses spaces, drops unshown characters and cuts to `max` characters. */
export const cleanText = (value: string | null | undefined, max: number) => {
  const text = (value ?? '').replace(UNSHOWN, ' ').replace(/\s+/g, ' ').trim();
  const chars = [...text];
  return chars.length > max ? chars.slice(0, max).join('').trimEnd() : text;
};

/** The stage an application counts at (see reachedStatus; history is oldest first). */
const stage = (app: SnapshotApplication) =>
  reachedStatus(app.status, app.statusChanges, app.interviewCount);

/** When an application got its offer (its latest change to Offered), for picking the newest offer. */
const offeredAt = (app: SnapshotApplication) =>
  Math.max(
    app.createdAt.getTime(),
    ...app.statusChanges
      .filter((change) => change.toStatus === 'OFFERED')
      .map((change) => change.changedAt.getTime()),
  );

export const buildSnapshot = (
  search: SnapshotSearch,
  applications: readonly SnapshotApplication[],
  options: ShareOptions,
  now: Date,
): ShareSnapshot => {
  // Archived applications are left out everywhere (counts, radar, dates, the
  // offer's company), so the picture matches the dashboard's totals.
  const apps = applications.filter((app) => !app.archived);
  const asOf = search.endedAt ?? now;
  // Applications can be dated before the search started (imports, edited dates).
  const start = Math.min(
    search.startedAt.getTime(),
    ...apps.map((app) => app.createdAt.getTime()),
  );
  const days = Math.max(1, Math.floor((asOf.getTime() - start) / DAY_MS));

  const blips = apps
    .map((app): ShareBlip => {
      const reached = stage(app);
      return {
        s: app.status,
        d: Math.max(
          0,
          Math.floor((asOf.getTime() - app.createdAt.getTime()) / DAY_MS),
        ),
        ...(app.status === 'REJECTED' &&
          reached !== 'PENDING' && { r: reached }),
      };
    })
    .sort((a, b) => a.d - b.d || a.s.localeCompare(b.s));

  const offered = apps
    .filter((app) => app.status === 'OFFERED')
    .sort((a, b) => offeredAt(b) - offeredAt(a));
  const offerCompany =
    options.showOfferCompany && offered.length > 0
      ? cleanText(offered[0].name, OFFER_COMPANY_MAX) || null
      : null;

  return {
    v: 1,
    theme: options.theme,
    asOf: asOf.toISOString(),
    days,
    ended: search.endedAt !== null,
    outcome: search.outcome,
    applications: apps.length,
    interviews: apps.filter((app) => stage(app) !== 'PENDING').length,
    offers: apps.filter((app) => stage(app) === 'OFFERED').length,
    blips,
    displayName: cleanText(options.displayName, DISPLAY_NAME_MAX) || null,
    offerCompany,
  };
};

/**
 * Changes when anything the picture is made from changes (an application
 * added, removed, archived, re-dated or moved to another stage; the search
 * ended; other options) or its duration would read differently ("1 week" to
 * "2 weeks"), but not for every passing day. Sharing again with the same
 * fingerprint reuses the existing link.
 */
export const snapshotFingerprint = (
  search: SnapshotSearch,
  applications: readonly SnapshotApplication[],
  snapshot: ShareSnapshot,
) => {
  // Archived applications aren't in the picture, so editing them changes nothing.
  const apps = applications
    .filter((app) => !app.archived)
    .map((app) => [app.id, app.status, app.createdAt.getTime(), stage(app)])
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  const data = {
    v: snapshot.v,
    startedAt: search.startedAt.getTime(),
    endedAt: search.endedAt?.getTime() ?? null,
    outcome: search.outcome,
    theme: snapshot.theme,
    displayName: snapshot.displayName,
    offerCompany: snapshot.offerCompany,
    // The duration as written ("2 weeks"): a link renews once it would read differently.
    duration: formatDuration(snapshot.days),
    apps,
  };
  return createHash('sha256').update(JSON.stringify(data)).digest('base64url');
};

const STATUSES: readonly ShareStatus[] = [
  'PENDING',
  'INTERVIEW',
  'OFFERED',
  'REJECTED',
];
const OUTCOMES: readonly ShareOutcome[] = ['OFFER', 'PAUSED', 'STOPPED'];

const count = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : 0;

/** Reads a stored snapshot back, keeping only known fields and values. */
export const parseSnapshot = (raw: unknown): ShareSnapshot | null => {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (r.v !== 1) return null;
  const blips = Array.isArray(r.blips) ? r.blips : [];
  return {
    v: 1,
    theme: r.theme === 'dark' ? 'dark' : 'light',
    asOf:
      typeof r.asOf === 'string' && !Number.isNaN(Date.parse(r.asOf))
        ? r.asOf
        : new Date(0).toISOString(),
    days: Math.max(1, count(r.days)),
    ended: r.ended === true,
    outcome: OUTCOMES.includes(r.outcome as ShareOutcome)
      ? (r.outcome as ShareOutcome)
      : null,
    applications: count(r.applications),
    interviews: count(r.interviews),
    offers: count(r.offers),
    blips: blips.flatMap((b: unknown) => {
      const blip = (b ?? {}) as Record<string, unknown>;
      if (!STATUSES.includes(blip.s as ShareStatus)) return [];
      const out: ShareBlip = { s: blip.s as ShareStatus, d: count(blip.d) };
      if (
        blip.s === 'REJECTED' &&
        (blip.r === 'INTERVIEW' || blip.r === 'OFFERED')
      ) {
        out.r = blip.r;
      }
      return [out];
    }),
    displayName:
      typeof r.displayName === 'string'
        ? cleanText(r.displayName, DISPLAY_NAME_MAX) || null
        : null,
    offerCompany:
      typeof r.offerCompany === 'string'
        ? cleanText(r.offerCompany, OFFER_COMPANY_MAX) || null
        : null,
  };
};

// ---------------------------------------------------------------------------
// Words, shared by the picture, the public page and the post text
// ---------------------------------------------------------------------------

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

/** "5 days", "9 weeks", "4 months". */
export const formatDuration = (days: number) => {
  if (days < 14) return plural(days, 'day');
  if (days < 120) return plural(Math.round(days / 7), 'week');
  return plural(Math.round(days / 30.44), 'month');
};

/** Whether the picture celebrates an offer. */
export const hasOffer = (s: ShareSnapshot) =>
  s.outcome === 'OFFER' || (!s.ended && s.offers > 0);

/** The big words on the picture, as two lines. */
export const headline = (s: ShareSnapshot): [string, string] => {
  const duration = formatDuration(s.days);
  if (hasOffer(s)) {
    if (s.ended) {
      return s.offerCompany
        ? [`Joining ${s.offerCompany}`, `after ${duration}`]
        : ['Found a job', `after ${duration}`];
    }
    return s.offerCompany
      ? [`Offer from ${s.offerCompany}`, `after ${duration}`]
      : ['Got an offer', `after ${duration}`];
  }
  return s.ended
    ? [`${duration} of`, 'job searching']
    : [duration, 'into my job search'];
};

/** "Alex's job search" or "Job search". */
export const kicker = (s: ShareSnapshot) =>
  s.displayName ? `${s.displayName}'s job search` : 'Job search';

/** "42 applications · 6 interviews · 1 offer" ("0 offers" left out). */
export const statsLine = (s: ShareSnapshot) =>
  [
    plural(s.applications, 'application'),
    plural(s.interviews, 'interview'),
    // Left out while there is none.
    ...(s.offers > 0 ? [plural(s.offers, 'offer')] : []),
  ].join(' · ');

/** Suggested post text (the user can edit it before posting). */
export const postText = (s: ShareSnapshot) => {
  const [first, second] = headline(s);
  return `${first} ${second}: ${statsLine(s)}. Tracked with Blipfer.`;
};
