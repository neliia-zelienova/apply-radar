import { useEffect, useMemo, useState } from "react";
import { CalendarClock, ChevronDown, ChevronUp, Info, Radar } from "lucide-react";
import { ApplicationStatus, getDaysSince, type Application } from "@apply-radar/shared";
import {
  formatWhen,
  Popover,
  PopoverContent,
  PopoverTrigger,
  STALE_AFTER_DAYS,
} from "@apply-radar/ui";
import { MiniRadar, RadarLegend, RadarWidget } from "./radar/radar-widget";

/** Whether the radar is open on phones (always shown from md up). */
const RADAR_OPEN_KEY = "apply-radar.overview-radar-open";

// Storage can be missing or blocked (private mode); the choice then just isn't remembered.
const readOpen = () => {
  try {
    return window.localStorage.getItem(RADAR_OPEN_KEY) === "1";
  } catch {
    return false;
  }
};
const writeOpen = (open: boolean) => {
  try {
    window.localStorage.setItem(RADAR_OPEN_KEY, open ? "1" : "0");
  } catch {
    // ignore
  }
};

/**
 * Upcoming interviews across the active applications, soonest first. A rejected
 * application's interviews won't happen, so they're left out.
 */
const upcomingInterviews = (applications: Application[], now: number) =>
  applications
    .filter((a) => !a.archived && a.status !== ApplicationStatus.REJECTED)
    .flatMap((app) =>
      (app.interviews ?? [])
        .filter((i) => new Date(i.scheduledAt).getTime() > now)
        .map((interview) => ({ app, interview })),
    )
    .sort((a, b) => a.interview.scheduledAt.localeCompare(b.interview.scheduledAt));

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Headline numbers for the active (not archived) applications. */
/**
 * "Now", moving on every 30 seconds, so an interview whose time passes moves
 * from upcoming to passed (in the tile and "Next up" together) while the page
 * stays open.
 */
const useNow = () => {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
};

const useOverviewStats = (applications: Application[], now: number) =>
  useMemo(() => {
    const active = applications.filter((a) => !a.archived);
    const count = (status: ApplicationStatus) => active.filter((a) => a.status === status).length;
    // One interview can belong to several applications: count it once.
    const upcoming = new Set(upcomingInterviews(applications, now).map((u) => u.interview.id)).size;
    // Passed ones count even if the application was rejected afterwards.
    const passed = new Set(
      active
        .flatMap((a) => a.interviews ?? [])
        .filter((i) => new Date(i.scheduledAt).getTime() <= now)
        .map((i) => i.id),
    ).size;
    return {
      total: active.length,
      pending: count(ApplicationStatus.PENDING),
      stale: active.filter(
        (a) =>
          a.status === ApplicationStatus.PENDING && getDaysSince(a.createdAt) >= STALE_AFTER_DAYS,
      ).length,
      upcomingInterviews: upcoming,
      passedInterviews: passed,
      interviewsHint: `${plural(upcoming, "upcoming interview")}, ${passed} passed`,
      offers: count(ApplicationStatus.OFFERED),
      rejected: count(ApplicationStatus.REJECTED),
    };
  }, [applications, now]);

const Stat = ({
  label,
  shortLabel,
  value,
  unit,
  hint,
  accent,
}: {
  label: string;
  /** Shown instead of `label` when the tile is too narrow for it. */
  shortLabel?: string;
  value: number;
  /** Small text after the number, e.g. "· 3 passed". */
  unit?: string;
  hint?: string;
  accent: string;
}) => (
  <div
    className="@container rounded-xl bg-black/[0.025] px-3.5 py-2.5 text-left dark:bg-white/[0.04]"
    title={hint}
  >
    <div className="truncate text-[11px] font-semibold uppercase tracking-wider text-gray-400 dark:text-slate-500">
      {shortLabel ? (
        <>
          <span className="@[10.5rem]:hidden">{shortLabel}</span>
          <span className="hidden @[10.5rem]:inline">{label}</span>
        </>
      ) : (
        label
      )}
    </div>
    <div className="mt-0.5 text-2xl font-bold tabular-nums" style={{ color: accent }}>
      {value}
      {unit && (
        <span className="ml-1.5 text-xs font-semibold text-gray-400 dark:text-slate-500">{unit}</span>
      )}
    </div>
  </div>
);

const headerButton =
  "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-teal-700 transition-colors hover:bg-teal-500/10 focus:outline-none focus-visible:ring-4 focus-visible:ring-teal-500/30 dark:text-teal-300";

const iconButton =
  "inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-teal-700 transition-colors hover:bg-teal-500/10 focus:outline-none focus-visible:ring-4 focus-visible:ring-teal-500/30 dark:text-teal-300";

/** Folds or opens the overview. */
const FoldButton = ({
  action,
  onClick,
  className = "",
}: {
  action: "collapse" | "expand";
  onClick: () => void;
  className?: string;
}) => (
  <button
    type="button"
    onClick={onClick}
    aria-label={action === "collapse" ? "Fold the overview" : "Open the full overview"}
    title={action === "collapse" ? "Fold" : "Open"}
    className={`${iconButton} bg-teal-500/[0.08] ring-1 ring-teal-500/20 hover:bg-teal-500/15 ${className}`}
  >
    {action === "collapse" ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
  </button>
);

/**
 * Top of the dashboard: a compact radar of the active applications next to the
 * headline numbers and the next interview. Clicking a blip (or the next
 * interview) hands the application to the page, which opens it in the list.
 */
export const OverviewCard = ({
  applications,
  search,
  hidden,
  selectedId,
  onPick,
  className = "",
  onCollapse,
}: {
  applications: Application[];
  search: string;
  hidden: ReadonlySet<ApplicationStatus>;
  selectedId: string | null;
  onPick: (id: string | null) => void;
  /** E.g. the fold-up animation (`.overview-card` in styles.css). */
  className?: string;
  onCollapse: () => void;
}) => {
  const [radarOpen, setRadarOpen] = useState(readOpen);
  const toggleRadar = () => {
    setRadarOpen((open) => {
      writeOpen(!open);
      return !open;
    });
  };

  const now = useNow();
  const stats = useOverviewStats(applications, now);

  // The soonest interview across the active applications.
  const upcoming = upcomingInterviews(applications, now)[0];

  return (
    <section
      data-radar-avoid
      aria-label="Overview"
      className={`${className} relative grid grid-cols-1 items-center gap-x-8 gap-y-3 rounded-[14px] p-4 sm:p-5 md:grid-cols-[minmax(0,300px)_minmax(0,1fr)] lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]`}
      style={{
        background: "var(--surface-card)",
        border: "1px solid var(--border-subtle)",
        boxShadow: "0 4px 24px rgba(0,0,0,0.08)",
      }}
    >
      <FoldButton action="collapse" onClick={onCollapse} className="absolute right-2 top-2 z-10" />
      {/* Phones: one column (header, radar, numbers). md and up: radar left, the rest right. */}
      <div className="contents md:order-last md:flex md:flex-col md:gap-3">
        {/* Room on the right for the fold button in the corner. */}
        <div className="order-1 flex items-center justify-between gap-2 pr-8">
          <h2 className="text-left text-sm font-semibold text-gray-900 dark:text-slate-100">
            At a glance
          </h2>
          <div className="flex items-center gap-1">
            <Popover>
              <PopoverTrigger asChild>
                <button type="button" className={headerButton}>
                  <Info className="h-3.5 w-3.5" />
                  <span className="max-sm:sr-only">How to read the radar</span>
                </button>
              </PopoverTrigger>
              <PopoverContent
                withArrow={false}
                align="end"
                collisionPadding={12}
                className="w-80 max-w-[calc(100vw-24px)] p-4 text-left"
                aria-label="How to read the radar"
              >
                <div className="mb-2 font-semibold">Reading the radar</div>
                <RadarLegend />
              </PopoverContent>
            </Popover>
            <button
              type="button"
              onClick={toggleRadar}
              aria-expanded={radarOpen}
              aria-controls="overview-radar"
              className={`${headerButton} md:hidden`}
            >
              <Radar className="h-3.5 w-3.5" />
              {radarOpen ? "Hide radar" : "Show radar"}
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform ${radarOpen ? "rotate-180" : ""}`}
              />
            </button>
          </div>
        </div>

        <div className="order-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
          <Stat label="Total" value={stats.total} accent="#0d9488" />
          <Stat
            label="Waiting"
            value={stats.pending}
            accent="#ca8a04"
            hint="Applied, no answer yet"
          />
          <Stat
            label={`No reply ${STALE_AFTER_DAYS}d+`}
            value={stats.stale}
            accent="#d97706"
            hint={`Applied ${STALE_AFTER_DAYS}+ days ago with no answer — consider following up`}
          />
          <Stat
            label="Upcoming interviews"
            shortLabel="Upcoming"
            value={stats.upcomingInterviews}
            unit={stats.passedInterviews ? `· ${stats.passedInterviews} passed` : undefined}
            accent="#0d9488"
            hint={stats.interviewsHint}
          />
          <Stat label="Offers" value={stats.offers} accent="#10b981" />
          <Stat label="Rejected" value={stats.rejected} accent="#dc2626" />
        </div>

        <div className="order-4">
          {upcoming ? (
            <button
              type="button"
              onClick={() => onPick(upcoming.app.id)}
              className="flex w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-xl bg-teal-500/[0.08] px-3.5 py-2.5 text-left text-sm text-teal-900 transition-colors hover:bg-teal-500/[0.14] focus:outline-none focus-visible:ring-4 focus-visible:ring-teal-500/30 dark:text-teal-100"
            >
              <CalendarClock className="h-4 w-4 shrink-0" />
              <span className="shrink-0 font-semibold">Next up</span>
              <span className="min-w-0 flex-1 truncate">
                {upcoming.app.name} · {upcoming.interview.name || "Interview"} ·{" "}
                {formatWhen(upcoming.interview.scheduledAt)}
              </span>
            </button>
          ) : (
            <div className="flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-left text-sm text-gray-500 dark:text-slate-400">
              <CalendarClock className="h-4 w-4 shrink-0" />
              No interviews coming up.
            </div>
          )}
        </div>
      </div>

      {/* Phones: closed until asked for. md and up: always, left of the numbers. */}
      <div
        id="overview-radar"
        className={`${radarOpen ? "flex" : "hidden"} order-2 justify-center md:order-first md:flex`}
      >
        <div className="overview-card__radar w-full max-w-[380px]">
          <RadarWidget
            applications={applications}
            search={search}
            hidden={hidden}
            selectedId={selectedId}
            onPick={onPick}
          />
        </div>
      </div>
    </section>
  );
};

/**
 * The overview folded up (once the card has scrolled away): a small radar
 * picture, the numbers and the upcoming interviews on one strip, fixed under
 * the greeting. A click anywhere on it opens the full card again (its button
 * is the keyboard way).
 */
export const OverviewMini = ({
  applications,
  onExpand,
}: {
  applications: Application[];
  /** Opens the full card; without it the strip is all there is (phones). */
  onExpand?: () => void;
}) => {
  const now = useNow();
  const stats = useOverviewStats(applications, now);
  const upcoming = upcomingInterviews(applications, now);
  // `short`: phones, where six tiles share a narrow strip.
  const items = [
    { label: "Total", short: "Total", value: stats.total, accent: "#0d9488" },
    { label: "Waiting", short: "Waiting", value: stats.pending, accent: "#ca8a04" },
    { label: `No reply ${STALE_AFTER_DAYS}d+`, short: "No reply", value: stats.stale, accent: "#d97706" },
    {
      label: "Upcoming",
      short: "Upcoming",
      value: stats.upcomingInterviews,
      accent: "#0d9488",
      hint: stats.interviewsHint,
      unit: stats.passedInterviews ? `· ${stats.passedInterviews} passed` : undefined,
    },
    { label: "Offers", short: "Offers", value: stats.offers, accent: "#10b981" },
    { label: "Rejected", short: "Rejected", value: stats.rejected, accent: "#dc2626" },
  ];
  return (
    <section
      aria-label={onExpand ? "Overview (folded)" : "Overview"}
      onClick={onExpand}
      title={onExpand ? "Open the full overview" : undefined}
      className={`flex items-center gap-3 rounded-[14px] p-2.5 sm:gap-4 sm:p-3 ${onExpand ? "cursor-pointer" : ""}`}
      style={{
        background: "var(--surface-card)",
        border: "1px solid var(--border-subtle)",
        boxShadow: "0 4px 24px rgba(0,0,0,0.08)",
      }}
    >
      <MiniRadar applications={applications} className="w-12 self-center sm:w-14" />
      <dl className="grid min-w-0 flex-1 grid-cols-3 gap-1.5 lg:grid-cols-6">
        {items.map(({ label, short, value, accent, hint, unit }) => (
          // Number above its label, like the full card's tiles.
          <div
            key={label}
            title={hint ?? label}
            className="flex min-w-0 flex-col-reverse rounded-lg bg-black/[0.025] px-2 py-1.5 text-left sm:px-2.5 dark:bg-white/[0.04]"
          >
            <dt className="truncate text-[10px] font-semibold uppercase leading-tight text-gray-400 sm:tracking-wider dark:text-slate-500">
              <span className="sm:hidden">{short}</span>
              <span className="max-sm:hidden">{label}</span>
            </dt>
            <dd className="truncate text-base font-bold leading-tight tabular-nums sm:text-lg" style={{ color: accent }}>
              {value}
              {unit && (
                <span className="ml-1 whitespace-nowrap text-[10px] font-semibold text-gray-400 dark:text-slate-500">
                  {unit}
                </span>
              )}
            </dd>
          </div>
        ))}
      </dl>
      {/* Upcoming interviews (from md up; phones keep the strip short). */}
      <div className="hidden w-56 shrink-0 items-center gap-2 px-1 text-left text-teal-900 md:flex xl:w-64 dark:text-teal-100">
        <CalendarClock className="h-4 w-4 shrink-0" />
        <div className="min-w-0 leading-tight">
          <div className="text-xs font-semibold">
            {stats.upcomingInterviews
              ? plural(stats.upcomingInterviews, "upcoming interview")
              : "No interviews coming up"}
          </div>
          {upcoming[0] && (
            <div className="mt-0.5 truncate text-[11px] opacity-80">
              Next: {upcoming[0].app.name} · {formatWhen(upcoming[0].interview.scheduledAt)}
            </div>
          )}
        </div>
      </div>
      {/* The strip's own click handles it. */}
      {onExpand && <FoldButton action="expand" onClick={() => {}} />}
    </section>
  );
};
