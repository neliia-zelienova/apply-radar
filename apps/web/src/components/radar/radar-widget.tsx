import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { ChevronRight } from "lucide-react";
import {
  ApplicationStatus,
  formatDaysAgo,
  getDaysSince,
  getStatusLabel,
  radarRing,
  type Application,
} from "@apply-radar/shared";
import {
  BLIP_DOT,
  GROUP_TEXT,
  nextInterview,
  Popover,
  PopoverAnchor,
  PopoverContent,
  STATUS_PILL,
  useRadarEffects,
} from "@apply-radar/ui";
import { polarToPercent } from "./geometry";
import { groupBlips, layoutBlips, TIME_TICKS } from "./layout";
import { Scope, type ScopeBlip } from "./scope";

/** More blips than this get the smaller hit area. */
const DENSE_AFTER = 24;
/** Spacing the layout aims for between blip centers. */
const BLIP_GAP_PX = 24;
/** Same-status blips closer than this (after spacing) are grouped. Above the small hit area's radius, so a click lands on the blip under it. */
const GROUP_WITHIN_PX = 18;
/** On a small scope only some rim labels fit. */
const FEW_TICKS_BELOW = 300;
const FEW_TICKS = new Set(["Today", "1m", "3m+"]);

/** Element width, rounded to 20px so small resizes don't lay the scope out again. */
const useWidth = (ref: RefObject<HTMLElement | null>, fallback: number) => {
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      // Hidden (closed on phones): keep the last size.
      if (entry.contentRect.width === 0) return;
      const next = Math.max(160, Math.round(entry.contentRect.width / 20) * 20);
      setWidth((prev) => (prev === next ? prev : next));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return width;
};

/** How to read the radar (behind the "How to read" button). */
export const RadarLegend = () => (
  <ul className="flex flex-col gap-2 text-sm text-gray-600 dark:text-slate-300">
    <li>
      <span className="font-medium text-gray-900 dark:text-slate-100">
        Closer to the center
      </span>{" "}
      — further along: applied, interview, offer.
    </li>
    <li>
      <span className="font-medium text-gray-900 dark:text-slate-100">
        Clockwise
      </span>{" "}
      — longer since you applied. A blip far round the Applied ring is waiting
      for a follow-up.
    </li>
    <li className="flex items-center gap-2">
      <span className="relative flex h-5 w-5 shrink-0 items-center justify-center">
        <span className="absolute h-5 w-5 rounded-full ring-[1.5px] ring-teal-500/70 dark:ring-teal-300/70" />
        <span
          className={`h-2 w-2 rounded-full ${BLIP_DOT[ApplicationStatus.INTERVIEW]}`}
        />
      </span>
      A ring means an interview is coming up.
    </li>
    <li className="flex items-center gap-2">
      <span
        className={`flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${BLIP_DOT[ApplicationStatus.PENDING]} ${GROUP_TEXT[ApplicationStatus.PENDING]}`}
      >
        3
      </span>
      A number is a few applications too close together; click it to list them.
    </li>
    <li className="text-gray-500 dark:text-slate-400">
      Click a blip to open it in the list. Faded blips are hidden by the filters
      below.
    </li>
  </ul>
);

/**
 * Compact radar for the dashboard: stage by distance, time since applying by angle.
 * Archived applications are left out. Applications that the search or status
 * filters hide stay in place but faded; a click hands the application to the page.
 */
export const RadarWidget = ({
  applications,
  search,
  hidden,
  selectedId,
  onPick,
}: {
  applications: Application[];
  search: string;
  /** Statuses switched off in the toolbar. */
  hidden: ReadonlySet<ApplicationStatus>;
  /** The application last opened from the radar, lit on the scope. */
  selectedId: string | null;
  /** A blip, or an entry of a group, was clicked; null when the lit blip is clicked again. */
  onPick: (id: string | null) => void;
}) => {
  const scopeRef = useRef<HTMLDivElement>(null);
  const scopeWidth = useWidth(scopeRef, 280);
  // A "+N" bubble whose list is open.
  const [openGroupKey, setOpenGroupKey] = useState<string | null>(null);
  // Taken once per render; good enough for "is this interview still ahead".
  const now = Date.now();

  const active = useMemo(
    () => applications.filter((a) => !a.archived),
    [applications],
  );
  const byId = useMemo(() => new Map(active.map((a) => [a.id, a])), [active]);

  // Spacing is in pixels, so a small scope spreads blips further (in percent).
  const minGap = (BLIP_GAP_PX / scopeWidth) * 100;
  const positions = useMemo(
    () =>
      layoutBlips(
        active.map((a) => ({
          id: a.id,
          status: a.status,
          ring: radarRing(a),
          daysAgo: getDaysSince(a.createdAt),
        })),
        minGap,
      ),
    [active, minGap],
  );
  // Grouped over every active application, so filtering doesn't move anything.
  const groups = useMemo(
    () =>
      groupBlips(
        active.map((a) => ({
          id: a.id,
          status: a.status,
          ...(positions.get(a.id) ?? { angle: 0, radius: 0.75 }),
        })),
        (GROUP_WITHIN_PX / scopeWidth) * 100,
      ),
    [active, positions, scopeWidth],
  );

  const needle = search.trim().toLowerCase();
  const isShown = (app: Application) =>
    !hidden.has(app.status) &&
    (!needle || app.name.toLowerCase().includes(needle));

  const blips: ScopeBlip[] = groups
    .map((group): ScopeBlip => {
      const members = group.ids.map((id) => byId.get(id)!);
      if (members.length === 1) {
        const [app] = members;
        return {
          id: group.key,
          label: app.name,
          ariaLabel: `${app.name}${app.position ? `, ${app.position}` : ""}: ${getStatusLabel(app.status)}, applied ${formatDaysAgo(app.createdAt).toLowerCase()}`,
          status: app.status,
          angle: group.angle,
          radius: group.radius,
          ping: !!nextInterview(app, now),
          large: !!app.favorite,
          dim: !isShown(app),
        };
      }
      return {
        id: group.key,
        label: `${members.length} applications`,
        ariaLabel: `${members.length} applications, ${getStatusLabel(group.status)}: ${members.map((m) => m.name).join(", ")}`,
        status: group.status,
        angle: group.angle,
        radius: group.radius,
        count: members.length,
        ping: members.some((m) => !!nextInterview(m, now)),
        dim: !members.some(isShown),
      };
    })
    // Tab goes round the dial.
    .sort((a, b) => a.angle - b.angle);

  const groupOf = new Map(
    groups.flatMap((g) => g.ids.map((id) => [id, g] as const)),
  );
  const openGroup = groups.find(
    (g) => g.key === openGroupKey && g.ids.length > 1,
  );
  // The blip that shows the selection: the app's own, or the group it's in.
  const litKey =
    openGroup?.key ??
    (selectedId ? (groupOf.get(selectedId)?.key ?? null) : null);
  const anchor = openGroup
    ? polarToPercent(openGroup.angle, openGroup.radius)
    : null;

  const size =
    scopeWidth < 360
      ? "xs"
      : blips.length > DENSE_AFTER || scopeWidth < 440
        ? "sm"
        : "md";
  const ticks =
    scopeWidth < FEW_TICKS_BELOW
      ? TIME_TICKS.filter((t) => FEW_TICKS.has(t.label))
      : TIME_TICKS;

  return (
    // Room around the scope for the time labels on the rim.
    <div ref={scopeRef} className="w-full px-7 py-6">
      <Scope
        ariaLabel="Your applications on the radar"
        blips={blips}
        selectedId={litKey}
        onSelect={(key) => {
          if (key === null) {
            // The lit blip again: close the open group; a group lit for the app
            // picked from it lists its apps; a single blip clears the selection.
            const litGroup = groups.find((g) => g.key === litKey);
            if (openGroup) setOpenGroupKey(null);
            else if (litGroup && litGroup.ids.length > 1)
              setOpenGroupKey(litGroup.key);
            else onPick(null);
            return;
          }
          const group = groups.find((g) => g.key === key);
          if (group && group.ids.length > 1) setOpenGroupKey(key);
          else {
            setOpenGroupKey(null);
            onPick(key);
          }
        }}
        ticks={ticks}
        blipSize={size}
      >
        <Popover
          open={!!openGroup}
          onOpenChange={(open) => !open && setOpenGroupKey(null)}
        >
          {anchor && (
            <PopoverAnchor asChild>
              <span
                aria-hidden
                className="pointer-events-none absolute h-6 w-6 -translate-x-1/2 -translate-y-1/2"
                style={{ left: `${anchor.left}%`, top: `${anchor.top}%` }}
              />
            </PopoverAnchor>
          )}
          {openGroup && (
            <PopoverContent
              withArrow={false}
              side="right"
              align="center"
              collisionPadding={12}
              // A click on the bubble itself toggles it (handled by onSelect).
              onPointerDownOutside={(event) => {
                const target = event.target as HTMLElement | null;
                if (
                  target?.closest(
                    `[data-blip-id="${CSS.escape(openGroup.key)}"]`,
                  )
                )
                  event.preventDefault();
              }}
              style={{
                maxHeight: "var(--radix-popover-content-available-height)",
              }}
              className="custom-scroll max-h-[360px] w-72 max-w-[calc(100vw-24px)] overflow-y-auto p-2"
              aria-label={`${openGroup.ids.length} applications`}
            >
              <div className="flex items-center justify-between gap-3 px-2 pb-2 pt-1">
                <span className="text-sm font-semibold">
                  {openGroup.ids.length} applications here
                </span>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${STATUS_PILL[openGroup.status]}`}
                >
                  {getStatusLabel(openGroup.status)}
                </span>
              </div>
              <ul className="flex flex-col gap-0.5">
                {openGroup.ids
                  .map((id) => byId.get(id)!)
                  .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
                  .map((app) => (
                    <li key={app.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setOpenGroupKey(null);
                          onPick(app.id);
                        }}
                        className={`flex w-full cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-black/[0.04] focus:outline-none focus-visible:ring-4 focus-visible:ring-teal-500/30 dark:hover:bg-white/[0.06] ${
                          isShown(app) ? "" : "opacity-50"
                        }`}
                      >
                        <span
                          className={`h-2.5 w-2.5 shrink-0 rounded-full ${BLIP_DOT[app.status]}`}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold">
                            {app.name}
                          </span>
                          <span className="block truncate text-xs text-gray-500 dark:text-slate-400">
                            {app.position ? `${app.position} · ` : ""}
                            {formatDaysAgo(app.createdAt)}
                          </span>
                        </span>
                        <ChevronRight className="h-4 w-4 shrink-0 text-gray-400 dark:text-slate-500" />
                      </button>
                    </li>
                  ))}
              </ul>
            </PopoverContent>
          )}
        </Popover>
      </Scope>
    </div>
  );
};

/** Plain dots for the small radar (a sketch: no glow). */
const MINI_DOT: Record<ApplicationStatus, string> = {
  [ApplicationStatus.PENDING]: "bg-amber-400",
  [ApplicationStatus.INTERVIEW]: "bg-teal-400",
  [ApplicationStatus.OFFERED]: "bg-emerald-500",
  [ApplicationStatus.REJECTED]: "bg-red-500/80",
};

/**
 * A small picture of the radar (the collapsed overview): rings, sweep and a dot
 * per active application, same placement as the big one. Nothing to click.
 */
export const MiniRadar = ({
  applications,
  className = "",
}: {
  applications: Application[];
  className?: string;
}) => {
  const { enabled: effects } = useRadarEffects();
  const active = useMemo(
    () => applications.filter((a) => !a.archived),
    [applications],
  );
  const positions = useMemo(
    () =>
      layoutBlips(
        active.map((a) => ({
          id: a.id,
          status: a.status,
          ring: radarRing(a),
          daysAgo: getDaysSince(a.createdAt),
        })),
        9,
      ),
    [active],
  );
  return (
    <div
      aria-hidden
      className={`scope relative aspect-square shrink-0 rounded-full ${effects ? "" : "scope--still"} ${className}`}
    >
      {["36%", "22%", "8%"].map((inset) => (
        <div
          key={inset}
          className="absolute rounded-full border border-teal-600/25 dark:border-teal-300/20"
          style={{ inset }}
        />
      ))}
      <div className="scope-sweep absolute inset-0 rounded-full" />
      {active.map((app) => {
        const position = positions.get(app.id);
        if (!position) return null;
        const { left, top } = polarToPercent(position.angle, position.radius);
        return (
          <span
            key={app.id}
            className={`absolute h-1 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full ${MINI_DOT[app.status]}`}
            style={{ left: `${left}%`, top: `${top}%` }}
          />
        );
      })}
    </div>
  );
};
