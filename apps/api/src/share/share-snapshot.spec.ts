import { describe, expect, it } from 'vitest';
import {
  buildSnapshot,
  cleanText,
  formatDuration,
  headline,
  parseSnapshot,
  postText,
  snapshotFingerprint,
  statsLine,
  type SnapshotApplication,
  type SnapshotSearch,
} from './share-snapshot';

const DAY = 86_400_000;
const now = new Date('2026-12-28T12:00:00Z');
const daysAgo = (days: number) => new Date(now.getTime() - days * DAY);

const app = (
  over: Partial<SnapshotApplication> & { id: string },
): SnapshotApplication => ({
  name: `Company ${over.id}`,
  status: 'PENDING',
  createdAt: daysAgo(3),
  archived: false,
  statusChanges: [],
  interviewCount: 0,
  ...over,
});

const running: SnapshotSearch = {
  startedAt: daysAgo(63),
  endedAt: null,
  outcome: null,
};

describe('buildSnapshot', () => {
  it('counts applications, interviews and offers ever reached', () => {
    const apps = [
      app({ id: 'a', status: 'PENDING' }),
      app({ id: 'b', status: 'INTERVIEW' }),
      // Rejected after an interview: still counts as an interview.
      app({
        id: 'c',
        status: 'REJECTED',
        statusChanges: [{ toStatus: 'INTERVIEW', changedAt: daysAgo(2) }],
      }),
      app({ id: 'd', status: 'OFFERED' }),
      // Archived: left out entirely (as in the dashboard's totals), even when
      // it reached an offer or is older than the search.
      app({ id: 'e', status: 'REJECTED', archived: true }),
      app({
        id: 'f',
        status: 'OFFERED',
        archived: true,
        createdAt: daysAgo(400),
        statusChanges: [{ toStatus: 'OFFERED', changedAt: daysAgo(3) }],
      }),
    ];
    const s = buildSnapshot(running, apps, { theme: 'light' }, now);
    expect(s).toMatchObject({
      applications: 4,
      interviews: 3,
      offers: 1,
      days: 63,
      ended: false,
      asOf: now.toISOString(),
    });
    expect(s.blips).toHaveLength(4);
  });

  it('dates an ended search at its end, and starts at the oldest application', () => {
    const ended: SnapshotSearch = {
      startedAt: daysAgo(30),
      endedAt: daysAgo(10),
      outcome: 'OFFER',
    };
    const s = buildSnapshot(
      ended,
      [
        app({ id: 'a', createdAt: daysAgo(40) }),
        app({ id: 'b', createdAt: daysAgo(12) }),
      ],
      { theme: 'dark' },
      now,
    );
    expect(s.asOf).toBe(daysAgo(10).toISOString());
    expect(s.days).toBe(30);
    expect(s.blips).toEqual([
      { s: 'PENDING', d: 2 },
      { s: 'PENDING', d: 30 },
    ]);
    expect(s.theme).toBe('dark');
  });

  it('keeps out names, positions, links, notes, interviews and ids', () => {
    const secrets = {
      id: '0b9c1d1e-6a43-4f7e-9d1e-5a9f3b1c2d4e',
      name: 'Secret Corp',
      position: 'Staff Wizard',
      url: 'https://jobs.example/secret',
      description: 'A secret summary',
      notes: 'Recruiter: Jane, jane@example.com',
      interviews: [{ name: 'Onsite', locationLink: 'https://meet.example/x' }],
    };
    // Extra fields as Prisma would never send them, to prove nothing is copied through.
    const apps = [
      {
        ...app({ id: secrets.id, status: 'OFFERED' }),
        ...secrets,
      } as SnapshotApplication,
    ];
    const s = buildSnapshot(running, apps, { theme: 'light' }, now);
    const json = JSON.stringify(s);
    for (const value of [
      secrets.id,
      secrets.name,
      secrets.position,
      secrets.url,
      secrets.description,
      'jane@example.com',
      'Onsite',
      'meet.example',
    ]) {
      expect(json).not.toContain(value);
    }
    expect(Object.keys(s.blips[0]).sort()).toEqual(['d', 's']);
  });

  it('counts and rings a rejection at the stage it got to', () => {
    const apps = [
      // Rejected after an interview: an interview, on the interview ring.
      app({
        id: 'a',
        status: 'REJECTED',
        statusChanges: [
          { toStatus: 'PENDING', changedAt: daysAgo(9) },
          { toStatus: 'INTERVIEW', changedAt: daysAgo(5) },
          { toStatus: 'REJECTED', changedAt: daysAgo(1) },
        ],
      }),
      // Interviews saved, but the status went straight to Rejected (older
      // data, imports): still an interview.
      app({
        id: 'b',
        status: 'REJECTED',
        statusChanges: [{ toStatus: 'REJECTED', changedAt: daysAgo(3) }],
        interviewCount: 2,
      }),
      // Turned down after an offer.
      app({
        id: 'c',
        status: 'REJECTED',
        statusChanges: [{ toStatus: 'OFFERED', changedAt: daysAgo(2) }],
      }),
      // Rejected right after applying: the outer edge, as before.
      app({ id: 'd', status: 'REJECTED' }),
      // Older than the history: only a "from Interview" row.
      app({
        id: 'f',
        status: 'REJECTED',
        statusChanges: [
          {
            fromStatus: 'INTERVIEW',
            toStatus: 'REJECTED',
            changedAt: daysAgo(1),
          },
        ],
      }),
      // Interviews saved while still Applied.
      app({ id: 'e', status: 'PENDING', interviewCount: 1 }),
    ];
    const s = buildSnapshot(running, apps, { theme: 'light' }, now);
    expect(s).toMatchObject({ applications: 6, interviews: 5, offers: 1 });
    expect(s.blips.map((b) => b.r ?? null).sort()).toEqual([
      'INTERVIEW',
      'INTERVIEW',
      'INTERVIEW',
      'OFFERED',
      null,
      null,
    ]);
    // Only rejected blips get a ring of their own.
    expect(s.blips.filter((b) => b.r).every((b) => b.s === 'REJECTED')).toBe(
      true,
    );
  });

  it('counts an application that went back at its status now', () => {
    const apps = [
      // Set to Interview by mistake, then back to Applied.
      app({
        id: 'a',
        status: 'PENDING',
        statusChanges: [
          { toStatus: 'PENDING', changedAt: daysAgo(9) },
          { toStatus: 'INTERVIEW', changedAt: daysAgo(5) },
          {
            fromStatus: 'INTERVIEW',
            toStatus: 'PENDING',
            changedAt: daysAgo(5),
          },
        ],
      }),
      // An offer taken back: an interview again, not an offer.
      app({
        id: 'b',
        name: 'Taken Back Ltd',
        status: 'INTERVIEW',
        statusChanges: [
          { toStatus: 'OFFERED', changedAt: daysAgo(4) },
          {
            fromStatus: 'OFFERED',
            toStatus: 'INTERVIEW',
            changedAt: daysAgo(4),
          },
        ],
      }),
    ];
    const s = buildSnapshot(
      running,
      apps,
      { theme: 'light', showOfferCompany: true },
      now,
    );
    expect(s).toMatchObject({ applications: 2, interviews: 1, offers: 0 });
    expect(s.offerCompany).toBeNull();
  });

  it("names the newest offer's company only when asked", () => {
    const apps = [
      app({
        id: 'a',
        name: 'Old Offer Inc',
        status: 'OFFERED',
        statusChanges: [{ toStatus: 'OFFERED', changedAt: daysAgo(20) }],
      }),
      app({
        id: 'b',
        name: '  Northwind \n Traders ',
        status: 'OFFERED',
        statusChanges: [{ toStatus: 'OFFERED', changedAt: daysAgo(2) }],
      }),
      app({ id: 'c', name: 'Not An Offer', status: 'INTERVIEW' }),
      // Archived: never named, even as the newest offer.
      app({
        id: 'd',
        name: 'Archived Offer',
        status: 'OFFERED',
        archived: true,
        statusChanges: [{ toStatus: 'OFFERED', changedAt: daysAgo(1) }],
      }),
    ];
    expect(
      buildSnapshot(running, apps, { theme: 'light' }, now).offerCompany,
    ).toBeNull();
    expect(
      buildSnapshot(
        running,
        apps,
        { theme: 'light', showOfferCompany: true },
        now,
      ).offerCompany,
    ).toBe('Northwind Traders');
    // No offer: nothing to name.
    expect(
      buildSnapshot(
        running,
        [apps[2]],
        { theme: 'light', showOfferCompany: true },
        now,
      ).offerCompany,
    ).toBeNull();
  });

  it('cleans the display name', () => {
    const s = buildSnapshot(
      running,
      [],
      { theme: 'light', displayName: ' Alex\u202e\u0000  Doe ' },
      now,
    );
    expect(s.displayName).toBe('Alex Doe');
    expect(
      buildSnapshot(running, [], { theme: 'light', displayName: '   ' }, now)
        .displayName,
    ).toBeNull();
    expect(cleanText('x'.repeat(50), 40)).toHaveLength(40);
  });
});

describe('snapshotFingerprint', () => {
  const apps = [app({ id: 'a' }), app({ id: 'b', status: 'INTERVIEW' })];
  const fp = (
    list: SnapshotApplication[],
    options = { theme: 'light' as const },
    at = now,
    search = running,
  ) =>
    snapshotFingerprint(search, list, buildSnapshot(search, list, options, at));

  it('changes with time only once the duration reads differently', () => {
    // 63 days: "9 weeks". 65: still 9 weeks. 68: "10 weeks".
    expect(fp(apps, undefined, new Date(now.getTime() + 2 * DAY))).toBe(
      fp(apps),
    );
    expect(fp(apps, undefined, new Date(now.getTime() + 5 * DAY))).not.toBe(
      fp(apps),
    );
  });

  it('changes when an application is added, removed, moved or archived', () => {
    const base = fp(apps);
    expect(fp([...apps, app({ id: 'c' })])).not.toBe(base);
    expect(fp([apps[0]])).not.toBe(base);
    expect(fp([apps[0], { ...apps[1], status: 'OFFERED' }])).not.toBe(base);
    expect(fp([apps[0], { ...apps[1], archived: true }])).not.toBe(base);
    expect(fp([{ ...apps[0], interviewCount: 1 }, apps[1]])).not.toBe(base);
  });

  it("doesn't change when an archived application is edited", () => {
    const archived = app({ id: 'z', archived: true });
    const base = fp([...apps, archived]);
    expect(base).toBe(fp(apps));
    expect(fp([...apps, { ...archived, status: 'OFFERED' }])).toBe(base);
  });

  it('changes with the options and when the search ends', () => {
    const base = fp(apps);
    expect(fp(apps, { theme: 'dark' } as never)).not.toBe(base);
    expect(fp(apps, { theme: 'light', displayName: 'Alex' } as never)).not.toBe(
      base,
    );
    expect(
      fp(apps, undefined, now, { ...running, endedAt: now, outcome: 'OFFER' }),
    ).not.toBe(base);
  });

  it("doesn't change when only a name, position or note changes", () => {
    expect(fp([{ ...apps[0], name: 'Renamed' }, apps[1]])).toBe(fp(apps));
  });
});

describe('a mistaken Offered', () => {
  it('doesn\'t say "Got an offer" once the application is rejected', () => {
    const s = buildSnapshot(
      running,
      [
        app({
          id: 'a',
          status: 'REJECTED',
          statusChanges: [
            { toStatus: 'PENDING', changedAt: daysAgo(9) },
            {
              fromStatus: 'PENDING',
              toStatus: 'OFFERED',
              changedAt: daysAgo(5),
            },
            {
              fromStatus: 'OFFERED',
              toStatus: 'PENDING',
              changedAt: daysAgo(5),
            },
            {
              fromStatus: 'PENDING',
              toStatus: 'REJECTED',
              changedAt: daysAgo(1),
            },
          ],
        }),
      ],
      { theme: 'light' },
      now,
    );
    expect(s).toMatchObject({ interviews: 0, offers: 0 });
    expect(s.blips[0].r).toBeUndefined();
  });
});

describe('cleanText', () => {
  it("drops what XML or the picture can't show", () => {
    expect(cleanText('A\uffffB\ufffeC', 40)).toBe('A B C');
    expect(cleanText('A\ud800B', 40)).toBe('A B');
    expect(cleanText('A\udc00', 40)).toBe('A');
    expect(cleanText('Zoë 😀 Li', 40)).toBe('Zoë 😀 Li');
    expect(cleanText('A\u200dB', 40)).toBe('A B');
  });

  it('cleans names stored before the rule existed', () => {
    const s = parseSnapshot({
      ...buildSnapshot(running, [], { theme: 'light' }, now),
      displayName: 'Alex\uffff',
    });
    expect(s?.displayName).toBe('Alex');
  });
});

describe('parseSnapshot', () => {
  it('keeps known fields only', () => {
    const s = buildSnapshot(
      running,
      [app({ id: 'a' })],
      { theme: 'dark' },
      now,
    );
    expect(parseSnapshot(JSON.parse(JSON.stringify(s)))).toEqual(s);
    const tampered = parseSnapshot({
      ...s,
      extra: 'x',
      blips: [
        { s: 'PENDING', d: 2, name: 'Leak' },
        { s: 'NOPE', d: 1 },
        { s: 'PENDING', d: 3, r: 'INTERVIEW' },
        { s: 'REJECTED', d: 4, r: 'OFFERED' },
        { s: 'REJECTED', d: 5, r: 'NOPE' },
      ],
      offers: -3,
    });
    expect(tampered).not.toHaveProperty('extra');
    expect(tampered?.blips).toEqual([
      { s: 'PENDING', d: 2 },
      { s: 'PENDING', d: 3 },
      { s: 'REJECTED', d: 4, r: 'OFFERED' },
      { s: 'REJECTED', d: 5 },
    ]);
    expect(tampered?.offers).toBe(0);
    expect(parseSnapshot({ v: 2 })).toBeNull();
    expect(parseSnapshot(null)).toBeNull();
  });
});

describe('words', () => {
  const base = buildSnapshot(
    running,
    [app({ id: 'a' })],
    { theme: 'light' },
    now,
  );

  it('formats durations', () => {
    expect(formatDuration(1)).toBe('1 day');
    expect(formatDuration(13)).toBe('13 days');
    expect(formatDuration(14)).toBe('2 weeks');
    expect(formatDuration(63)).toBe('9 weeks');
    expect(formatDuration(200)).toBe('7 months');
  });

  it('writes the headline for each kind of search', () => {
    expect(headline(base)).toEqual(['9 weeks', 'into my job search']);
    expect(headline({ ...base, ended: true, outcome: 'PAUSED' })).toEqual([
      '9 weeks of',
      'job searching',
    ]);
    expect(headline({ ...base, offers: 1 })).toEqual([
      'Got an offer',
      'after 9 weeks',
    ]);
    expect(
      headline({
        ...base,
        ended: true,
        outcome: 'OFFER',
        offerCompany: 'Northwind',
      }),
    ).toEqual(['Joining Northwind', 'after 9 weeks']);
  });

  it('leaves "0 offers" out of the numbers', () => {
    expect(statsLine(base)).toBe('1 application · 0 interviews');
    expect(
      statsLine({ ...base, applications: 42, interviews: 6, offers: 1 }),
    ).toBe('42 applications · 6 interviews · 1 offer');
    expect(postText(base)).toBe(
      '9 weeks into my job search: 1 application · 0 interviews. Tracked with Blipfer.',
    );
  });
});
