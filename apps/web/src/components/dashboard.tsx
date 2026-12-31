import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";
import { CornerUpLeft, Plus, RefreshCw, Share2 } from "lucide-react";
import {
  APPLICATION_STATUSES,
  CURRENT_JOB_SEARCH,
  createRemoteRepository,
  type ApplicationSortField,
  ApplicationStatus,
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
import { AiAgentsDialog, ConnectAgentButton } from "./ai-agents";
import { ExportCsvDialog } from "./export-csv-dialog";
import { ImportCsv, type ImportCsvHandle } from "./import-csv";
import { BrandLink } from "./brand-link";
import { GetExtensionButton } from "./get-extension-button";
import { JobSearchMenu } from "./job-search-menu";
import { ShareDialog } from "./share-dialog";
import { searchTitle } from "../utils/job-search-labels";
import { useJobSearches } from "../hooks/use-job-searches";
import { useApiTokens } from "../hooks/use-api-tokens";
import { PHONE_QUERY, useMediaQuery } from "../hooks/use-media-query";
import { OverviewCard, OverviewMini } from "./overview-card";
import { SiteFooter } from "./site-footer";

/**
 * The overview folds as the page scrolls, following the scroll: the card goes
 * up with the page, sinking back, while the strip above the toolbar fades in
 * (`--fold` on `cardRef` and on `stripRef`, which holds the strip: 0 at the
 * top, 1 at the fold point, where the toolbar sticks under the room kept for
 * the strip; see `.overview-card` in styles.css). `folded`: the toolbar has stuck, so the strip
 * can be clicked. It only reads the scroll, so nothing moves on its own and the
 * page keeps its height.
 * `markRef`: an empty element right above the toolbar, where the toolbar would
 * be without sticking. `stuckTop`: where the toolbar sticks (px from the top).
 */
const useOverviewFold = (
  enabled: boolean,
  markRef: RefObject<HTMLElement | null>,
  cardRef: RefObject<HTMLElement | null>,
  stripRef: RefObject<HTMLElement | null>,
  stuckTop: number,
) => {
  const [folded, setFolded] = useState(false);
  // How far the page scrolls before the toolbar sticks.
  const foldPoint = useCallback(() => {
    const mark = markRef.current;
    return mark ? Math.max(0, mark.getBoundingClientRect().top + window.scrollY - stuckTop) : 0;
  }, [markRef, stuckTop]);

  useEffect(() => {
    if (!enabled) {
      setFolded(false);
      return;
    }
    let frame = 0;
    const update = () => {
      frame = 0;
      const point = foldPoint();
      const y = window.scrollY;
      const progress = point > 0 ? Math.min(1, Math.max(0, y / point)) : 0;
      cardRef.current?.style.setProperty("--fold", progress.toFixed(3));
      stripRef.current?.style.setProperty("--fold", progress.toFixed(3));
      setFolded(point > 0 && y >= point - 1);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    // The card changes height when its radar opens or closes.
    const observer = new ResizeObserver(schedule);
    if (cardRef.current) observer.observe(cardRef.current);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      cancelAnimationFrame(frame);
    };
  }, [enabled, foldPoint, cardRef, stripRef]);

  return [folded, foldPoint] as const;
};

/** Scrolls the page, smoothly unless the user prefers less motion. */
const scrollPageTo = (top: number) => {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({ top, behavior: reduce ? "auto" : "smooth" });
};

/**
 * What scrolls up under a stuck part (the card under the greeting, the list
 * under the toolbar) fades out at that part's bottom edge: they have no
 * background, so the page's radar shows through them. `--fade-at` is that edge
 * in the content's coordinates, set straight on the style (no re-render while
 * scrolling); see `.dashboard-content` in styles.css.
 * A script follows the scroll here, so on a very fast flick the edge can trail
 * for a frame.
 */
const useFadeUnderTop = (
  contentRef: RefObject<HTMLElement | null>,
  topRef: RefObject<HTMLElement | null>,
  /** Both are rendered (measure again when they appear). */
  mounted = true,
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
    // The top can change height (e.g. the column labels come and go).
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
  }, [contentRef, topRef, mounted]);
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
  // Header and greeting: always in place. The overview card scrolls with the
  // page; the toolbar then sticks under the head, with the folded strip above it.
  const headRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const miniRef = useRef<HTMLDivElement>(null);
  const toolbarMarkRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);

  const jobSearches = useJobSearches();
  const apiTokens = useApiTokens();
  const [aiAgentsOpen, setAiAgentsOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const importRef = useRef<ImportCsvHandle>(null);
  // The job search shown: null = the current one.
  const [viewingId, setViewingId] = useState<string | null>(null);
  const viewing = viewingId
    ? (jobSearches.searches.find((s) => s.id === viewingId) ?? null)
    : null;
  // Share works on the search on screen, current or past.
  const shareSearch = viewing ?? jobSearches.current;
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
  const headHeight = useHeight(headRef);
  const miniHeight = useHeight(miniRef, showContent && !isPhone);
  const toolbarHeight = useHeight(toolbarRef, showContent);
  // Where the toolbar sticks: under the head and the room for the strip.
  const toolbarTop = headHeight + miniHeight;
  // What stays on screen once folded; the list scrolls under it.
  const foldedTopHeight = toolbarTop + toolbarHeight;
  const [folded, foldPoint] = useOverviewFold(
    showContent && !isPhone,
    toolbarMarkRef,
    cardRef,
    toolbarRef,
    toolbarTop,
  );
  const contentRef = useRef<HTMLDivElement>(null);
  const footerRef = useRef<HTMLElement>(null);
  const footerHeight = useHeight(footerRef);
  useFadeUnderTop(cardRef, headRef, showContent && !isPhone);
  useFadeUnderTop(contentRef, toolbarRef, showContent);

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

  // From the radar: make sure the list shows it (clear what hides it), then open it there.
  // The list scrolls to the row, past the card, which folds on the way.
  const pickFromRadar = (id: string | null) => {
    setRadarSelected(id);
    if (!id) return;
    const app = store.allApplications.find((a) => a.id === id);
    if (!app) return;
    if (search.trim() && !app.name.toLowerCase().includes(search.trim().toLowerCase()))
      setSearch("");
    if (hidden.has(app.status)) toggleStatus(app.status);
    setFocus({ id, nonce: Date.now() });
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
      {/* Header and greeting: always in place (phones: they scroll away). No
          background: the card fades out under them (useFadeUnderTop). */}
      <div ref={headRef} className={isPhone ? "relative z-40" : "sticky top-0 z-40"}>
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
                onOpenAiAgents={() => setAiAgentsOpen(true)}
                onExportCsv={() => setExportOpen(true)}
                // New applications go to the current search, so not while viewing a past one.
                onImportCsv={viewing ? undefined : () => importRef.current?.pickFile()}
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
                onShare={shareSearch ? () => setShareOpen(true) : undefined}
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
              {shareSearch && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setShareOpen(true)}
                  aria-label="Share your radar"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  <span className="max-sm:hidden">Share</span>
                </Button>
              )}
              {/* New applications go to the current search, so not while viewing a past one. */}
              {!viewing && (
                <>
                  <AddByLinkButton onCreate={(app) => store.createApplication(app)} />
                  {/* With the AI agent button (and its separator), so they wrap together. */}
                  <span className="inline-flex items-center gap-2">
                    <ApplicationForm
                      onSave={(app) => store.createApplication(app)}
                      triggerComponent={
                        <Button variant="primary" size="sm">
                          <Plus className="h-4 w-4" />
                          Add application
                        </Button>
                      }
                    />
                    <ConnectAgentButton tokens={apiTokens.tokens} onClick={() => setAiAgentsOpen(true)} />
                  </span>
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

      {showContent && (
        <>
          {isPhone ? (
            // Phones: the numbers only, always open.
            <div className="mx-auto max-w-6xl px-[18px] pt-4">
              <OverviewMini applications={store.allApplications} />
            </div>
          ) : (
            // Radar and numbers: scroll up with the page under the greeting,
            // sinking back on the way (--fold, see .overview-card in styles.css).
            <div ref={cardRef} className="dashboard-overview mx-auto -mb-6 max-w-6xl px-[18px] pb-6 pt-4">
              <OverviewCard
                applications={store.allApplications}
                search={search}
                hidden={hidden}
                selectedId={radarSelected}
                onPick={pickFromRadar}
                className="overview-card"
                onCollapse={() => scrollPageTo(foldPoint())}
              />
            </div>
          )}
          {/* Where the toolbar would be without sticking. */}
          <div ref={toolbarMarkRef} />
          {/* Search and sorting stay in reach while scrolling: the toolbar sticks
              under the head once the card has gone, and the folded strip fades in
              above it as the card goes (off the layout, so nothing below moves). */}
          <div
            ref={toolbarRef}
            className={isPhone ? "relative z-30" : "dashboard-toolbar sticky z-30"}
            style={isPhone ? undefined : { top: toolbarTop }}
            data-overview-folded={folded || undefined}
          >
            <div className="relative mx-auto max-w-6xl px-[18px] pb-3 pt-4">
              {!isPhone && (
                <div
                  ref={miniRef}
                  className="overview-mini absolute inset-x-0 bottom-full px-[18px] pt-4"
                  inert={!folded}
                >
                  <OverviewMini
                    applications={store.allApplications}
                    onExpand={() => scrollPageTo(0)}
                  />
                </div>
              )}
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
          </div>
        </>
      )}

      {/* Only the visible parts are data-radar-avoid (not this column), so background
          blips can still show in the empty space around and between them. */}
      {/* The list and the footer fade out under the toolbar together. */}
      <div
        ref={contentRef}
        className="dashboard-content"
        // Rows opened from the radar scroll to just under the folded top.
        style={{ "--sticky-top": `${isPhone ? 0 : foldedTopHeight}px` } as CSSProperties}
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
                height: headHeight
                  ? `max(8rem, calc(100dvh - ${headHeight + footerHeight}px - 1.5rem))`
                  : undefined,
              }}
            >
              <ApplicationListSkeleton />
            </div>
          ) : (
            // Tall enough that the page can always scroll to the fold point (a short
            // list doesn't stop it half folded), and no more: once folded, a short
            // list and the footer just fill the screen.
            <div
              data-radar-avoid
              className="pt-3"
              style={{
                minHeight: foldedTopHeight && !isPhone
                  ? `calc(100vh - ${foldedTopHeight + footerHeight}px - 1.5rem + 1px)`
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
                onImport={() => importRef.current?.pickFile()}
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

      <AiAgentsDialog open={aiAgentsOpen} onOpenChange={setAiAgentsOpen} tokens={apiTokens} />
      {shareSearch && (
        <ShareDialog
          open={shareOpen}
          onOpenChange={setShareOpen}
          search={shareSearch}
          hasOffer={store.allApplications.some((app) => !app.archived && app.status === ApplicationStatus.OFFERED)}
        />
      )}
      <ExportCsvDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        viewing={viewing}
        searches={jobSearches.searches}
      />
      <ImportCsv
        ref={importRef}
        onImported={() => {
          void store.reload();
          // The search's application count changed.
          void jobSearches.reload();
        }}
      />
    </>
  );
};
