import { useEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from "react";
import { CornerUpLeft, Plus, RefreshCw } from "lucide-react";
import {
  APPLICATION_STATUSES,
  CURRENT_JOB_SEARCH,
  createRemoteRepository,
  type ApplicationSortField,
  type ApplicationStatus,
} from "@apply-radar/shared";
import {
  AppHeader,
  ApplicationForm,
  ApplicationList,
  ApplicationListSkeleton,
  ApplicationListColumns,
  ApplicationsToolbar,
  BannerAction,
  Button,
  SortMenu,
  StatusBanner,
  useApplicationsStore,
  useAvatarSettings,
  type AvatarStore,
} from "@apply-radar/ui";
import { api } from "../api";
import type { Profile } from "../hooks/use-session";
import { AccountMenu } from "./account-menu";
import { AddByLinkButton } from "./add-by-link";
import { BrandLink } from "./brand-link";
import { GetExtensionButton } from "./get-extension-button";
import { JobSearchMenu } from "./job-search-menu";
import { searchTitle } from "../utils/job-search-labels";
import { useJobSearches } from "../hooks/use-job-searches";
import { PHONE_QUERY, useMediaQuery } from "../hooks/use-media-query";
import { OverviewCard, OverviewMini } from "./overview-card";
import { SiteFooter } from "./site-footer";

/** Scrolled further than this (px), the overview folds up. */
const COLLAPSE_OFFSET = 10;
/** Keep in sync with the transitions of `.overview-slot` in styles.css. */
const OVERVIEW_SLIDE_MS = 520;

/**
 * Whether the overview is folded. Scrolling folds it once the page passes
 * `offset` (for a full card taller than the screen: once its end has shown),
 * and opens it again when the page gets back to the very top after having
 * scrolled away. Each move needs a new crossing, so neither a scroll jump
 * caused by the page changing height nor a choice made with the widget's
 * button is undone right away. `toggle` is that button.
 */
const useCollapseOnScroll = (
  enabled: boolean,
  topRef: RefObject<HTMLElement | null>,
  offset = COLLAPSE_OFFSET,
) => {
  const [collapsed, setCollapsed] = useState(false);
  const collapsedRef = useRef(false);
  // May fold: has been within `offset` of the top since it last opened.
  const canFold = useRef(true);
  // May open: has been scrolled past `offset` since it last folded.
  const canOpen = useRef(false);

  const apply = (next: boolean) => {
    collapsedRef.current = next;
    setCollapsed(next);
  };

  useEffect(() => {
    if (!enabled) return;
    // Folding the card shortens the page above the list; the browser mustn't
    // scroll to make up for it.
    const root = document.documentElement;
    const previous = root.style.overflowAnchor;
    root.style.overflowAnchor = "none";

    const onScroll = () => {
      const y = window.scrollY;
      if (collapsedRef.current) {
        if (y > offset) canOpen.current = true;
        else if (y <= 0 && canOpen.current) {
          canOpen.current = false;
          canFold.current = true;
          apply(false);
        }
        return;
      }
      if (y <= offset) {
        canFold.current = true;
        return;
      }
      const top = topRef.current;
      if (!canFold.current || !top || top.getBoundingClientRect().bottom > window.innerHeight) return;
      // Scrolled down through a card taller than the screen: start the list
      // right under the folded top, as for a short card.
      if (top.offsetHeight > window.innerHeight) window.scrollTo({ top: offset + 1, behavior: "instant" });
      canFold.current = false;
      canOpen.current = false;
      apply(true);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      root.style.overflowAnchor = previous;
    };
  }, [enabled, topRef, offset]);

  // The widget's button: stays as chosen until the next crossing.
  const toggle = (next: boolean) => {
    canFold.current = !next && window.scrollY <= offset;
    canOpen.current = false;
    apply(next);
  };
  return [collapsed, toggle] as const;
};

/**
 * The list scrolling up under the fixed top (which has no background below the
 * header) fades out at the top's bottom edge, in its empty bottom padding.
 * `--fade-at` is that edge in the list's coordinates, set straight on the style
 * (no re-render while scrolling); see `.dashboard-content` in styles.css.
 */
const useFadeUnderTop = (
  contentRef: RefObject<HTMLElement | null>,
  topRef: RefObject<HTMLElement | null>,
) => {
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const content = contentRef.current;
      const top = topRef.current;
      if (!content || !top) return;
      const edge = top.getBoundingClientRect().bottom - content.getBoundingClientRect().top;
      content.style.setProperty("--fade-at", `${Math.round(edge)}px`);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    // The top changes height while the overview folds or opens.
    const observer = new ResizeObserver(schedule);
    if (topRef.current) observer.observe(topRef.current);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      cancelAnimationFrame(frame);
    };
  }, [contentRef, topRef]);
};

/** Element height, kept up to date. `mounted`: the element is rendered (measure again when it appears). */
const useHeight = (ref: RefObject<HTMLElement | null>, mounted = true) => {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if (!mounted || !element) return;
    const observer = new ResizeObserver(() => setHeight(element.offsetHeight));
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, mounted]);
  return height;
};

/** Window height, kept up to date. */
const useViewportHeight = () => {
  const [height, setHeight] = useState(() => window.innerHeight);
  useEffect(() => {
    const update = () => setHeight(window.innerHeight);
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  return height;
};

/** Signed-in view: same applications as the extension, read/written via the API. */
export const Dashboard = ({
  profile,
  onSignOut,
  onDeleteAccount,
}: {
  profile: Profile;
  onSignOut: () => void;
  onDeleteAccount: () => Promise<void>;
}) => {
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<ApplicationSortField>("date");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");
  // The toolbar's filters; the radar fades what they hide.
  const [hidden, setHidden] = useState<ReadonlySet<ApplicationStatus>>(new Set());
  const [showArchived, setShowArchived] = useState(false);
  // Last application opened from the radar (lit there), and a request for the list to open it.
  const [radarSelected, setRadarSelected] = useState<string | null>(null);
  const [focus, setFocus] = useState<{ id: string; nonce: number } | null>(null);
  // Header, greeting, overview and toolbar: always in place.
  const topRef = useRef<HTMLDivElement>(null);
  const topHeight = useHeight(topRef);
  const viewportHeight = useViewportHeight();
  // The fixed parts that stay when the overview is folded (they don't change
  // size while it folds), for the list's scroll room below.
  const headRef = useRef<HTMLDivElement>(null);
  const miniRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);

  const jobSearches = useJobSearches();
  // The job search shown: null = the current one.
  const [viewingId, setViewingId] = useState<string | null>(null);
  const viewing = viewingId
    ? (jobSearches.searches.find((s) => s.id === viewingId) ?? null)
    : null;
  // "Add one here" in the empty list: a key while its form is open, else 0.
  const [addingFromEmpty, setAddingFromEmpty] = useState(0);
  // The current search the list belongs to. When it changes (a search started
  // here, or in another tab or device: seen on focus or Refresh), the version
  // goes up and the list loads again. The first one loaded doesn't count.
  const currentId = jobSearches.current?.id ?? null;
  const [listFor, setListFor] = useState({ id: currentId, version: 0 });
  if (currentId !== null && currentId !== listFor.id) {
    setListFor({ id: currentId, version: listFor.id ? listFor.version + 1 : listFor.version });
  }
  // A new repository per search (and version): the store clears and reloads.
  const repository = useMemo(
    () => createRemoteRepository(api, viewingId ?? "current"),
    // version: same scope ("current"), but a different search behind it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [viewingId, listFor.version],
  );
  const avatarStore = useMemo<AvatarStore>(
    () => ({ load: api.users.getAvatar, save: api.users.setAvatar }),
    [],
  );
  const { avatar, saveAvatar } = useAvatarSettings({
    seed: profile.userId,
    store: avatarStore,
  });
  const store = useApplicationsStore({
    repository,
    search,
    // Statuses are filtered by the toolbar chips (several at once), not here.
    filterStatus: "All",
    sortBy,
    sortOrder,
  });

  const showContent = !(store.isLoading && store.allApplications.length === 0);
  // Phones: just the numbers strip, and the top scrolls away with the page. A
  // radar card that folds while scrolling made the page jump on a small screen,
  // and pushed the list below the fold.
  const isPhone = useMediaQuery(PHONE_QUERY);
  const [collapsed, toggleCollapsed] = useCollapseOnScroll(showContent && !isPhone, topRef);
  const foldedTopHeight =
    useHeight(headRef) + useHeight(miniRef, showContent) + useHeight(toolbarRef, showContent);
  const contentRef = useRef<HTMLDivElement>(null);
  const footerRef = useRef<HTMLElement>(null);
  const footerHeight = useHeight(footerRef);
  useFadeUnderTop(contentRef, topRef);
  // A top taller than the screen (a full card on a small screen) sticks with its
  // bottom edge at the bottom of the screen, so all of it can be scrolled to.
  const stickyTop = isPhone ? 0 : Math.min(0, viewportHeight - topHeight);

  const viewSearch = (id: string | null) => {
    setRadarSelected(null);
    setViewingId(id);
  };

  const startSearch = async (input: Parameters<typeof jobSearches.start>[0]) => {
    // The new current search reloads the list (see listFor).
    await jobSearches.start(input);
    viewSearch(null);
  };

  // Viewing a past search: rows can go back to the current one. "current" is
  // resolved by the API, so it's right even if a search was started elsewhere.
  const moveToCurrent = async (id: string) => {
    const moved = await store.updateApplication(id, (app) => ({
      ...app,
      jobSearchId: CURRENT_JOB_SEARCH,
    }));
    if (moved) {
      // It no longer belongs to the search shown.
      await store.reload();
      void jobSearches.reload();
    }
  };

  const toggleStatus = (status: ApplicationStatus) =>
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(status)) next.delete(status);
      else next.add(status);
      return next;
    });

  // A row to open once the overview has folded: by timer while it slides, or
  // (reduced motion) once the folded top has been measured, below.
  const focusTimer = useRef(0);
  const pendingFocus = useRef<string | null>(null);
  useEffect(() => () => window.clearTimeout(focusTimer.current), []);
  // The row lands under --sticky-top, so it has to hold the folded height first.
  useEffect(() => {
    const id = pendingFocus.current;
    if (!id) return;
    pendingFocus.current = null;
    setFocus({ id, nonce: Date.now() });
  }, [topHeight]);

  // From the radar: make sure the list shows it (clear what hides it), then open it there.
  const pickFromRadar = (id: string | null) => {
    // Only the latest pick may open its row.
    window.clearTimeout(focusTimer.current);
    pendingFocus.current = null;
    setRadarSelected(id);
    if (!id) return;
    const app = store.allApplications.find((a) => a.id === id);
    if (!app) return;
    if (search.trim() && !app.name.toLowerCase().includes(search.trim().toLowerCase()))
      setSearch("");
    if (hidden.has(app.status)) toggleStatus(app.status);
    const go = () => setFocus({ id, nonce: Date.now() });
    // Fold the overview first, then go to the row once the list has moved up
    // (scrolling while it moves would miss the row).
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (collapsed) go();
    else if (reduceMotion) pendingFocus.current = id;
    else focusTimer.current = window.setTimeout(go, OVERVIEW_SLIDE_MS + 40);
    toggleCollapsed(true);
  };

  // store.applications is already searched and sorted.
  const needle = search.trim().toLowerCase();
  const matching = store.allApplications.filter(
    (a) => !a.archived && (!needle || a.name.toLowerCase().includes(needle)),
  );
  const counts = Object.fromEntries(APPLICATION_STATUSES.map((s) => [s, 0])) as Record<
    ApplicationStatus,
    number
  >;
  for (const app of matching) counts[app.status] += 1;
  const archivedCount = store.allApplications.filter((a) => a.archived).length;
  const listed = store.applications.filter(
    (a) => !hidden.has(a.status) && (showArchived || !a.archived),
  );
  const emptyMessage =
    store.allApplications.length === 0
      ? viewing
        ? { title: "No applications in this search", hint: "Go back to your current search above." }
        : { title: "No applications yet", hint: "Add one with the buttons above, or from the extension." }
      : needle
        ? {
            title: `Nothing on the radar under “${search.trim()}”`,
            hint: "Try another company name, or clear the search.",
            radarOn: true,
          }
        : // Only archived ones left, and they're hidden: no status chip would help.
          !showArchived && store.allApplications.every((a) => a.archived)
          ? { title: "Everything is archived", hint: "Show archived applications with the Archived chip above." }
          : { title: "Nothing to show", hint: "Every status is switched off above." };

  return (
    <>
      {/* Header, greeting, overview and toolbar: always in place; the list scrolls
          under them. Only the header has a background: the list fades out at
          the bottom edge instead (.dashboard-content). */}
      <div
        ref={topRef}
        className={isPhone ? "relative z-40" : "sticky z-40"}
        style={isPhone ? undefined : { top: stickyTop }}
        data-overview-collapsed={(collapsed && !isPhone) || undefined}
      >
        {/* Header and greeting. */}
        <div ref={headRef}>
          {/* Same header as the extension, minus its sweep (the page background moves). */}
          <AppHeader
            animated={false}
            paddingBottom={18}
            contentClassName="mx-auto w-full max-w-6xl"
            wrapBrand={(brand) => <BrandLink>{brand}</BrandLink>}
            right={
              <div className="flex items-center gap-2">
                <GetExtensionButton />
                <AccountMenu
                  profile={profile}
                  avatar={avatar}
                  onSaveAvatar={saveAvatar}
                  onSignOut={onSignOut}
                  onDeleteAccount={onDeleteAccount}
                />
              </div>
            }
          />
          <div className="mx-auto max-w-6xl px-[18px] pt-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div data-radar-avoid className="text-left">
                <h1 className="text-xl font-semibold text-gray-900 dark:text-slate-100">
                  {profile.name ? `Hi, ${profile.name.split(" ")[0]}` : "Your applications"}
                </h1>
                <JobSearchMenu
                  current={jobSearches.current}
                  past={jobSearches.past}
                  viewing={viewing}
                  onView={(search) => viewSearch(search?.id ?? null)}
                  onOpen={() => void jobSearches.reload()}
                  onStart={startSearch}
                />
              </div>
              <div data-radar-avoid className="flex flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    void store.reload();
                    // A search may have been started elsewhere.
                    void jobSearches.reload();
                  }}
                  aria-label="Reload applications"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${store.isLoading ? "animate-spin" : ""}`} />
                  {/* Phones: icon only, so the buttons fit on one line. */}
                  <span className="max-sm:hidden">Refresh</span>
                </Button>
                {/* New applications go to the current search, so not while viewing a past one. */}
                {!viewing && (
                  <>
                    <AddByLinkButton onCreate={(app) => store.createApplication(app)} />
                    <ApplicationForm
                      onSave={(app) => store.createApplication(app)}
                      triggerComponent={
                        <Button variant="primary" size="sm">
                          <Plus className="h-4 w-4" />
                          Add application
                        </Button>
                      }
                    />
                  </>
                )}
              </div>
            </div>
            {viewing && (
              <div data-radar-avoid className="mt-3">
                <StatusBanner
                  tone="info"
                  actions={
                    <BannerAction onClick={() => viewSearch(null)}>
                      Back to current search
                    </BannerAction>
                  }
                >
                  You're looking at a past search: {searchTitle(viewing)}. Changes are saved;
                  use “Move to current search” in a row's menu to bring one back.
                </StatusBanner>
              </div>
            )}
          </div>
        </div>

        <div className="mx-auto max-w-6xl px-[18px]">
          {showContent && (
            <>
              {isPhone ? (
                // Phones: the numbers only, always open.
                <div className="pt-4">
                  <OverviewMini applications={store.allApplications} />
                </div>
              ) : (
                <>
                  {/* Radar and numbers; fold into the strip below while the list is
                      scrolled (or by hand). See .overview-slot in styles.css. */}
                  <div className="overview-slot">
                    <div className="overview-clip" inert={collapsed}>
                      <div className="pt-4">
                        <OverviewCard
                          applications={store.allApplications}
                          search={search}
                          hidden={hidden}
                          selectedId={radarSelected}
                          onPick={pickFromRadar}
                          className="overview-card"
                          onCollapse={() => toggleCollapsed(true)}
                        />
                      </div>
                    </div>
                  </div>
                  <div className="overview-mini-slot">
                    <div className="overview-clip" inert={!collapsed}>
                      <div ref={miniRef} className="pt-4">
                        <OverviewMini
                          applications={store.allApplications}
                          onExpand={() => toggleCollapsed(false)}
                        />
                      </div>
                    </div>
                  </div>
                </>
              )}
              {/* Search and sorting stay in reach while scrolling. */}
              <div ref={toolbarRef} className="pb-3 pt-4">
            <ApplicationsToolbar
              search={search}
              onSearch={setSearch}
              counts={counts}
              hidden={hidden}
              onToggleStatus={toggleStatus}
              archived={{
                count: archivedCount,
                shown: showArchived,
                onToggle: () => setShowArchived((v) => !v),
              }}
            >
              <SortMenu
                sortBy={sortBy}
                sortOrder={sortOrder}
                onChange={(by, order) => {
                  setSortBy(by);
                  setSortOrder(order);
                }}
              />
            </ApplicationsToolbar>
                {/* Column labels stay with the toolbar, over the scrolling rows. */}
                {listed.length > 0 && <ApplicationListColumns className="mt-4" />}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Only the visible parts are data-radar-avoid (not this column), so background
          blips can still show in the empty space around and between them. */}
      {/* The list and the footer fade out under the fixed top together. */}
      <div
        ref={contentRef}
        className="dashboard-content"
        // Rows opened from the radar scroll to just under the fixed top.
        style={{ "--sticky-top": `${topHeight + stickyTop}px` } as CSSProperties}
      >
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-[18px] pb-6">
          {store.error && (
            <StatusBanner
              tone="error"
              actions={
                <>
                  <BannerAction onClick={() => void store.reload()}>Reload</BannerAction>
                  <BannerAction onClick={store.clearError}>Dismiss</BannerAction>
                </>
              }
            >
              {store.error}
            </StatusBanner>
          )}

          {!showContent ? (
            // Exactly the screen's free height, so the footer sits at the bottom
            // instead of jumping once the applications arrive. The placeholder rows
            // are clipped and fade out if they don't fit (phones), so the page never
            // scrolls while loading. dvh: the visible height on mobile browsers
            // (vh includes the space behind their address bar).
            // pt-3 like the list, so the real rows land where the placeholders were.
            <div
              className="overflow-hidden pt-3 [mask-image:linear-gradient(to_bottom,black_70%,transparent)]"
              style={{
                height: topHeight
                  ? `max(8rem, calc(100dvh - ${topHeight + footerHeight}px - 1.5rem))`
                  : undefined,
              }}
            >
              <ApplicationListSkeleton />
            </div>
          ) : (
            // Just tall enough that, with the overview folded, a short list still
            // leaves the page scrolled past the offset (so it stays folded), and no
            // more: extra room would let the list scroll up under the fixed top.
            // From the folded parts' sizes, which hold still while it folds; the
            // footer counts as room, so with a short list it ends at the screen's bottom.
            // pt-3: just past the offset, the first row still clears the fade edge.
            <div
              data-radar-avoid
              className="pt-3"
              style={{
                minHeight: foldedTopHeight && !isPhone
                  ? `calc(100vh - ${foldedTopHeight + footerHeight}px - 1.5rem + ${COLLAPSE_OFFSET + 2}px)`
                  : undefined,
              }}
            >
              <ApplicationList
                applications={listed}
                onUpdate={store.updateApplication}
                onArchive={(id, archived) =>
                  void store.updateApplication(id, (app) => ({ ...app, archived }))
                }
                onDelete={(id) => void store.deleteApplication(id)}
                onAddApplication={
                  !viewing && store.allApplications.length === 0
                    ? () => setAddingFromEmpty(Date.now())
                    : undefined
                }
                rowActions={
                  viewing
                    ? (app) => [
                        {
                          label: "Move to current search",
                          icon: CornerUpLeft,
                          action: () => void moveToCurrent(app.id),
                        },
                      ]
                    : undefined
                }
                emptyMessage={emptyMessage}
                columns={false}
                focus={focus}
                onFocused={() => setFocus(null)}
                // The radar lights the row it opened, until another row opens or that one closes.
                onRowToggle={(id, open) => {
                  if (open ? id !== radarSelected : id === radarSelected) setRadarSelected(null);
                }}
              />
            </div>
          )}
        </div>
        <SiteFooter ref={footerRef} />
      </div>

      {addingFromEmpty > 0 && (
        <ApplicationForm
          key={addingFromEmpty}
          externalOpen
          onSave={async (app) => {
            const saved = await store.createApplication(app);
            if (saved) setAddingFromEmpty(0);
            return saved;
          }}
          onCancel={() => setAddingFromEmpty(0)}
        />
      )}
    </>
  );
};
