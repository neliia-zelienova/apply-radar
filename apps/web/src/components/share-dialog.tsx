import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Check, Copy, Download, Link2, Loader2, RefreshCw, Share2 } from "lucide-react";
import {
  SHARE_DISPLAY_NAME_MAX,
  searchTitle,
  shareIntentUrl,
  type JobSearch,
  type ShareFormat,
  type ShareLink,
  type ShareTheme,
} from "@apply-radar/shared";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  StatusBanner,
  Textarea,
  TooltipContent,
  TooltipProvider,
  TooltipRoot,
  TooltipTrigger,
  useThemeContext,
} from "@apply-radar/ui";
import { api } from "../api";

const FORMATS: { value: ShareFormat; label: string; ratio: string; width: number; height: number }[] = [
  { value: "square", label: "Square", ratio: "1:1", width: 1080, height: 1080 },
  { value: "portrait", label: "Portrait", ratio: "4:5", width: 1080, height: 1350 },
  { value: "landscape", label: "Wide", ratio: "16:9", width: 1920, height: 1080 },
  { value: "link", label: "Link preview", ratio: "1.91:1", width: 1200, height: 630 },
];

/** The preview's tallest size, so the dialog fits a laptop screen (portrait is the tallest). */
const PREVIEW_MAX_HEIGHT = "min(58vh, 520px)";

const NETWORKS = [
  { value: "linkedin", label: "LinkedIn" },
  { value: "x", label: "X" },
  { value: "threads", label: "Threads" },
] as const;

/** Waits until typing pauses, so the preview isn't redrawn on every key. */
const useDebounced = <T,>(value: T, ms: number) => {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
};

/**
 * Characters the API drops from names: control characters, zero-width and
 * text-direction marks, and what XML can't hold. A copy of UNSHOWN in
 * apps/api/src/share/share-snapshot.ts: change both together.
 */
const UNSHOWN =
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;

/** As the API stores it: unshown characters dropped, single spaces, trimmed. */
const cleanName = (name: string) => name.replace(UNSHOWN, " ").replace(/\s+/g, " ").trim();

const errorText = (e: unknown, fallback: string) =>
  e instanceof Error && e.message && !/^Request failed/.test(e.message) ? e.message : fallback;

/** "Copy" that says "Copied" for a moment. */
/**
 * An icon-only copy button with a tooltip, sat inside the field it copies
 * (the field keeps room for it on the right). If the browser won't let us write
 * to the clipboard, it selects the text in `target` so the user can copy it.
 */
const CopyButton = ({ text, label, target }: { text: string; label: string; target: string }) => {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  // Radix closes a tooltip on click; keep it open to show "Copied".
  const [hover, setHover] = useState(false);
  const tip = state === "copied" ? "Copied" : state === "failed" ? "Selected: press Ctrl+C or ⌘C" : label;
  return (
    <TooltipProvider>
      <TooltipRoot open={hover || state !== "idle"} onOpenChange={setHover}>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={label}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(text);
                setState("copied");
                setTimeout(() => setState("idle"), 2000);
              } catch {
                const field = document.getElementById(target);
                if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
                  field.focus();
                  field.select();
                }
                setState("failed");
                setTimeout(() => setState("idle"), 4000);
              }
            }}
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-gray-500 transition-colors hover:bg-black/[0.07] hover:text-gray-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-slate-100"
          >
            {state === "copied" ? (
              <Check className="h-4 w-4 text-teal-600 dark:text-teal-300" />
            ) : (
              <Copy className="h-4 w-4" />
            )}
          </button>
        </TooltipTrigger>
        <TooltipContent>{tip}</TooltipContent>
      </TooltipRoot>
      <span role="status" className="sr-only">
        {state === "copied" ? `${label}: copied` : ""}
      </span>
    </TooltipProvider>
  );
};

const choiceClass = (active: boolean) =>
  `cursor-pointer rounded-full border px-3 py-1.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 ${
    active
      ? "border-teal-600 bg-teal-600 text-white dark:border-teal-400 dark:bg-teal-400 dark:text-slate-900"
      : "border-gray-200 text-gray-700 hover:border-teal-500/50 dark:border-white/15 dark:text-slate-200"
  }`;

/**
 * "Share radar": a picture of the search (any time, not only when it ended)
 * to download in several sizes, and a public link to post on LinkedIn, X or
 * Threads. The picture shows counts and blips only; the name and the offer's
 * company appear only when the user adds them.
 */
export const ShareDialog = ({
  open,
  onOpenChange,
  search,
  hasOffer,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  search: JobSearch;
  /** An application of this search is at Offer (so its company can be named). */
  hasOffer: boolean;
}) => {
  const { theme: appTheme } = useThemeContext();
  /** Download: pick a size. Link: the preview is the link's own picture (1.91:1). */
  const [tab, setTab] = useState<"download" | "link">("download");
  const [downloadFormat, setDownloadFormat] = useState<ShareFormat>("square");
  const format: ShareFormat = tab === "link" ? "link" : downloadFormat;
  const [theme, setTheme] = useState<ShareTheme>(appTheme);
  const [displayName, setDisplayName] = useState("");
  const [showOfferCompany, setShowOfferCompany] = useState(false);
  /** The user changed an option since the dialog opened (the link's choices then don't overwrite it). */
  const touched = useRef(false);
  const choose =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      touched.current = true;
      set(value);
    };
  /**
   * Counts openings (and search changes): a reply that arrives after the
   * dialog closed or moved to another search is dropped.
   */
  const session = useRef(0);
  /** The search the options were last chosen for. */
  const optionsFor = useRef<string | null>(null);

  const [preview, setPreview] = useState<{ url: string; key: string } | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  /** Bumped by "Try again" to draw the preview again. */
  const [retry, setRetry] = useState(0);

  // undefined: not loaded yet; null: not shared.
  const [link, setLink] = useState<ShareLink | null | undefined>(undefined);
  const [linkBusy, setLinkBusy] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [postText, setPostText] = useState("");
  const [confirmStop, setConfirmStop] = useState(false);

  const name = cleanName(useDebounced(displayName, 400));
  const offerCompany = hasOffer && showOfferCompany;
  const key = `${search.id}|${format}|${theme}|${name}|${offerCompany}`;

  // The search's link, when the dialog opens; its choices become the defaults,
  // so the picture and the link match.
  useEffect(() => {
    if (!open) return;
    const mine = ++session.current;
    setLink(undefined);
    setTab("download");
    setLinkError(null);
    setPostText("");
    setLinkBusy(false);
    setConfirmStop(false);
    touched.current = false;
    // Another search: nothing carries over (least of all naming the offer's company).
    if (optionsFor.current !== search.id) {
      optionsFor.current = search.id;
      setTheme(appTheme);
      setDisplayName("");
      setShowOfferCompany(false);
    }
    api.shares
      .current(search.id)
      .then((current) => {
        if (session.current !== mine) return;
        setLink(current);
        if (current) {
          // Already shared: open on the link, with its choices unless the user changed some meanwhile.
          setTab("link");
          if (!touched.current) {
            setTheme(current.theme);
            setDisplayName(current.displayName ?? "");
            setShowOfferCompany(!!current.offerCompany);
          }
          setPostText(current.text);
        }
      })
      .catch((e: unknown) => {
        if (session.current !== mine) return;
        setLink(null);
        setLinkError(errorText(e, "Couldn't check whether this search is shared."));
      });
    // A counter, not a DOM node: the cleanup means to bump its current value.
    const sessions = session;
    return () => {
      // Closed or another search: replies to this opening are dropped.
      sessions.current++;
    };
    // appTheme: only the default when the dialog opens on another search.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, search.id]);

  // The preview: the same PNG the download saves (drawn by the server).
  useEffect(() => {
    if (!open) return;
    // Dropped once the options change or the dialog closes, so a late reply
    // never shows (or leaks) a picture of other choices or another search.
    let cancelled = false;
    setPreviewError(null);
    api.shares
      .image(search.id, { format, theme, displayName: name, showOfferCompany: offerCompany })
      .then((blob) => {
        if (cancelled) return;
        setPreview((old) => {
          if (old) URL.revokeObjectURL(old.url);
          return { url: URL.createObjectURL(blob), key };
        });
      })
      .catch((e: unknown) => {
        if (!cancelled) setPreviewError(errorText(e, "Couldn't draw the picture."));
      });
    return () => {
      cancelled = true;
    };
  }, [open, search.id, format, theme, name, offerCompany, key, retry]);

  // Free the last picture when the dialog closes.
  useEffect(() => {
    if (open) return;
    setPreview((old) => {
      if (old) URL.revokeObjectURL(old.url);
      return null;
    });
  }, [open]);

  const loading = !preview || preview.key !== key;
  const size = FORMATS.find((f) => f.value === format)!;

  const download = () => {
    if (!preview || loading) return;
    const a = document.createElement("a");
    a.href = preview.url;
    a.download = `blipfer-radar-${size.ratio.replace(":", "x")}-${theme}.png`;
    a.click();
  };

  const linkMatches =
    !!link &&
    link.theme === theme &&
    (link.displayName ?? "") === cleanName(displayName) &&
    !!link.offerCompany === offerCompany;
  const linkCurrent = !!link && linkMatches && link.upToDate;

  const createLink = async () => {
    const mine = session.current;
    setLinkBusy(true);
    setLinkError(null);
    try {
      const created = await api.shares.create(search.id, {
        theme,
        displayName: cleanName(displayName),
        showOfferCompany: offerCompany,
      });
      if (session.current !== mine) return;
      setLink(created);
      setPostText(created.text);
    } catch (e) {
      if (session.current === mine) {
        setLinkError(errorText(e, "Couldn't make the link. Check your connection and try again."));
      }
    } finally {
      setLinkBusy(false);
    }
  };

  const stopSharing = async () => {
    const mine = session.current;
    setLinkBusy(true);
    setLinkError(null);
    try {
      await api.shares.stop(search.id);
      if (session.current !== mine) return;
      setLink(null);
      setPostText("");
    } catch (e) {
      if (session.current === mine) setLinkError(errorText(e, "Couldn't stop sharing. Try again."));
    } finally {
      setLinkBusy(false);
      setConfirmStop(false);
    }
  };

  const TABS = ["download", "link"] as const;
  /** Arrow keys, Home and End move between the tabs (and focus the new one). */
  const onTabKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const at = TABS.indexOf(tab);
    const next =
      event.key === "ArrowRight"
        ? TABS[(at + 1) % TABS.length]
        : event.key === "ArrowLeft"
          ? TABS[(at + TABS.length - 1) % TABS.length]
          : event.key === "Home"
            ? TABS[0]
            : event.key === "End"
              ? TABS[TABS.length - 1]
              : null;
    if (!next) return;
    event.preventDefault();
    setTab(next);
    document.getElementById(`share-tab-${next}`)?.focus();
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-5xl!">
          <DialogHeader>
            <DialogTitle>Share your radar</DialogTitle>
            <DialogDescription>
              A picture of {search.endedAt ? `"${searchTitle(search)}"` : "your current search"}: how many
              applications, interviews and offers, and where they sit on the radar. Company names,
              positions, links and notes are never on it.
            </DialogDescription>
          </DialogHeader>

          <div className="mt-2 grid gap-6 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
            {/* Preview: stays in view if the right column scrolls. */}
            <div className="flex items-start justify-center md:sticky md:top-0 md:self-start">
              <div
                className="relative w-full overflow-hidden rounded-xl bg-black/[0.04] ring-1 ring-black/10 dark:bg-white/[0.04] dark:ring-white/10"
                // As wide as the column, but never taller than the limit: keeps the picture's shape.
                style={{
                  aspectRatio: `${size.width} / ${size.height}`,
                  maxWidth: `calc(${PREVIEW_MAX_HEIGHT} * ${size.width / size.height})`,
                }}
              >
                {preview && (
                  <img
                    src={preview.url}
                    alt="Preview of the picture"
                    className={`block h-full w-full object-contain transition-opacity ${loading ? "opacity-50" : ""}`}
                  />
                )}
                {loading && !previewError && (
                  <span className="absolute inset-0 flex items-center justify-center">
                    <Loader2 className="h-6 w-6 animate-spin text-teal-600 dark:text-teal-300" />
                    <span className="sr-only">Drawing the picture…</span>
                  </span>
                )}
                {previewError && (
                  <div
                    role="alert"
                    className="absolute inset-x-3 top-3 flex flex-wrap items-center gap-2 text-sm text-red-700 dark:text-red-300"
                  >
                    {previewError}
                    <Button type="button" variant="secondary" size="sm" onClick={() => setRetry((n) => n + 1)}>
                      <RefreshCw className="h-4 w-4" />
                      Try again
                    </Button>
                  </div>
                )}
              </div>
            </div>

            <div className="flex min-w-0 flex-col gap-4">
              {/* For both the download and the link */}
              <div role="group" aria-labelledby="share-theme" className="flex items-center gap-3">
                <span id="share-theme" className="text-sm font-medium text-gray-700 dark:text-slate-200">
                  Theme
                </span>
                <div className="flex flex-wrap gap-2">
                  {(["light", "dark"] as const).map((value) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={theme === value}
                      onClick={() => choose(setTheme)(value)}
                      className={choiceClass(theme === value)}
                    >
                      {value === "light" ? "Light" : "Dark"}
                    </button>
                  ))}
                </div>
              </div>

              <Field
                label="Your name (optional)"
                hint={
                  <span className="text-xs text-gray-500 dark:text-slate-400">
                    Shown as "{cleanName(displayName) || "Alex"}'s job search". Empty: anonymous.
                  </span>
                }
              >
                <Input
                  aria-label="Your name"
                  placeholder="e.g. Alex"
                  maxLength={SHARE_DISPLAY_NAME_MAX}
                  value={displayName}
                  onChange={(event) => choose(setDisplayName)(event.target.value)}
                />
              </Field>

              {hasOffer && (
                <label className="flex cursor-pointer items-start gap-2.5 text-sm text-gray-700 dark:text-slate-200">
                  <Checkbox
                    className="mt-0.5"
                    checked={showOfferCompany}
                    onCheckedChange={choose(setShowOfferCompany)}
                    ariaLabel="Name the company of my offer"
                  />
                  <span>
                    Name the company of my offer
                    <span className="block text-xs text-gray-500 dark:text-slate-400">
                      Only that one company; no others are ever shown.
                    </span>
                  </span>
                </label>
              )}

              {/* Download or post */}
              <div
                role="tablist"
                aria-label="How to share"
                onKeyDown={onTabKey}
                className="mt-1 grid grid-cols-2 gap-1 rounded-xl bg-black/[0.05] p-1 dark:bg-white/[0.06]"
              >
                {(
                  [
                    { value: "download", label: "Download", icon: Download },
                    { value: "link", label: "Post with a link", icon: Link2 },
                  ] as const
                ).map(({ value, label, icon: Icon }) => (
                  <button
                    key={value}
                    type="button"
                    role="tab"
                    id={`share-tab-${value}`}
                    aria-selected={tab === value}
                    // Only the selected tab's panel is rendered.
                    aria-controls={tab === value ? `share-panel-${value}` : undefined}
                    tabIndex={tab === value ? 0 : -1}
                    onClick={() => setTab(value)}
                    className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 ${
                      tab === value
                        ? "bg-white text-gray-900 shadow-sm dark:bg-slate-800 dark:text-slate-100"
                        : "text-gray-600 hover:text-gray-900 dark:text-slate-400 dark:hover:text-slate-100"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    {label}
                  </button>
                ))}
              </div>

              {tab === "download" ? (
                <div
                  role="tabpanel"
                  id="share-panel-download"
                  aria-labelledby="share-tab-download"
                  className="flex flex-col gap-4"
                >
                  <fieldset>
                    <legend className="mb-2 text-sm font-medium text-gray-700 dark:text-slate-200">Size</legend>
                    <div className="flex flex-wrap gap-2">
                      {FORMATS.map((f) => (
                        <button
                          key={f.value}
                          type="button"
                          aria-pressed={downloadFormat === f.value}
                          onClick={() => setDownloadFormat(f.value)}
                          className={choiceClass(downloadFormat === f.value)}
                        >
                          {f.label} <span className="opacity-70">{f.ratio}</span>
                        </button>
                      ))}
                    </div>
                  </fieldset>
                  <p className="-mt-1 text-xs text-gray-500 dark:text-slate-400">
                    Downloading shares nothing: post the picture yourself, anywhere.
                  </p>
                  <div>
                    <Button type="button" variant="primary" size="sm" disabled={loading} onClick={download}>
                      <Download className="h-4 w-4" />
                      Download PNG
                    </Button>
                  </div>
                </div>
              ) : (
                <div
                  role="tabpanel"
                  id="share-panel-link"
                  aria-labelledby="share-tab-link"
                  className="flex flex-col gap-3"
                >
                  <p className="text-sm text-gray-500 dark:text-slate-400">
                    Anyone with the link sees only this picture, as the link's preview on LinkedIn, X and Threads.
                  </p>

                  {linkError && (
                    <p
                      role="alert"
                      className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-700 dark:text-red-200"
                    >
                      {linkError}
                    </p>
                  )}

                  {link === undefined ? (
                    <p className="flex items-center gap-2 text-sm text-gray-500 dark:text-slate-400">
                      <Loader2 className="h-4 w-4 animate-spin" /> Checking…
                    </p>
                  ) : !link ? (
                    <div>
                      <Button type="button" variant="primary" size="sm" disabled={linkBusy} onClick={() => void createLink()}>
                        {linkBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Share2 className="h-4 w-4" />}
                        Create public link
                      </Button>
                    </div>
                  ) : (
                    <>
                      {!linkCurrent && (
                        <StatusBanner tone="info">
                          <span className="flex flex-wrap items-center justify-between gap-2">
                            <span>
                              {linkMatches
                                ? "Your search changed since this link was made."
                                : "This link has your earlier choices."}
                            </span>
                            <Button type="button" variant="secondary" size="sm" disabled={linkBusy} onClick={() => void createLink()}>
                              {linkBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                              Update link
                            </Button>
                          </span>
                        </StatusBanner>
                      )}

                      {/* The copy button sits inside the field, in room kept free on the right. */}
                      <div className="relative">
                        <Input
                          id="share-link-url"
                          aria-label="Public link"
                          readOnly
                          value={link.url}
                          onFocus={(event) => event.currentTarget.select()}
                          className="pr-11!"
                        />
                        <span className="absolute top-1 right-1">
                          <CopyButton text={link.url} label="Copy link" target="share-link-url" />
                        </span>
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <label htmlFor="share-post-text" className="text-sm font-medium text-gray-700 dark:text-slate-300">
                          Post text
                        </label>
                        <div className="relative">
                          <Textarea
                            id="share-post-text"
                            rows={3}
                            maxLength={250}
                            value={postText}
                            onChange={(event) => setPostText(event.target.value)}
                            className="pr-11!"
                          />
                          <span className="absolute top-1.5 right-1.5">
                            <CopyButton text={postText} label="Copy post text" target="share-post-text" />
                          </span>
                        </div>
                        <span className="text-xs text-gray-500 dark:text-slate-400">
                          X and Threads add it to the post. LinkedIn takes only the link: paste the text yourself.
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm text-gray-500 dark:text-slate-400">Share on</span>
                        {NETWORKS.map((network) => (
                          <a
                            key={network.value}
                            href={shareIntentUrl(network.value, link.url, postText)}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Share on ${network.label}`}
                            className="inline-flex items-center rounded-lg bg-teal-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-teal-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-teal-500/30 dark:bg-teal-400 dark:text-slate-900 dark:hover:bg-teal-300"
                          >
                            {network.label}
                          </a>
                        ))}
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="ml-auto text-red-600 dark:text-red-300"
                          disabled={linkBusy}
                          onClick={() => setConfirmStop(true)}
                        >
                          Stop sharing
                        </Button>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmStop} onOpenChange={setConfirmStop}>
        <AlertDialogContent>
          <AlertDialogHeader icon={<Share2 size={18} />} tone="warning">
            <AlertDialogTitle>Stop sharing this search?</AlertDialogTitle>
            <AlertDialogDescription>
              Every link to this search stops working, including links in posts you already made: they'll show
              "not found". Sites that already saved the preview may keep showing it for a while. You can share
              again later; that makes a new link.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel asChild>
              <Button variant="secondary" size="sm">
                Cancel
              </Button>
            </AlertDialogCancel>
            <AlertDialogAction asChild>
              <Button
                variant="danger"
                size="sm"
                onClick={(event) => {
                  event.preventDefault();
                  void stopSharing();
                }}
              >
                Stop sharing
              </Button>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};
