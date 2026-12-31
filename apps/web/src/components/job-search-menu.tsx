import { useState, type FormEvent } from "react";
import { Check, ChevronDown, History, Loader2, Rocket, Share2 } from "lucide-react";
import { ApiError, JobSearchOutcome, type JobSearch } from "@apply-radar/shared";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRoot,
  DropdownMenuTrigger,
  Field,
  Input,
} from "@apply-radar/ui";
import { OUTCOME_LABELS, plural, searchPeriod, searchTitle } from "../utils/job-search-labels";

const itemClass =
  "flex cursor-pointer items-start gap-2.5 rounded-lg px-3 py-2 text-left text-sm outline-none data-[highlighted]:bg-black/[0.05] dark:data-[highlighted]:bg-white/[0.07]";

/**
 * Under the greeting: which job search the dashboard shows, a switch to past
 * searches, and "Start a new search".
 */
export const JobSearchMenu = ({
  current,
  past,
  viewing,
  onView,
  onOpen,
  onStart,
  onShare,
}: {
  current: JobSearch | null;
  past: JobSearch[];
  /** The search shown; null = the current one. */
  viewing: JobSearch | null;
  onView: (search: JobSearch | null) => void;
  /** The menu opened (refresh the counts). */
  onOpen: () => void;
  onStart: (input: { name?: string; outcome?: JobSearchOutcome }) => Promise<unknown>;
  /** Opens "Share your radar" for the search shown. */
  onShare?: () => void;
}) => {
  const [starting, setStarting] = useState(false);
  const shown = viewing ?? current;

  return (
    <>
      <DropdownMenuRoot onOpenChange={(open) => open && onOpen()}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="-mx-1 inline-flex max-w-[min(36rem,calc(100vw-48px))] cursor-pointer items-center gap-1 rounded-md px-1 text-sm text-gray-500 hover:text-gray-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 dark:text-slate-400 dark:hover:text-slate-200"
          >
            <span className="truncate">
              {shown
                ? viewing
                  ? `Past search: ${searchTitle(viewing)}`
                  : searchTitle(shown)
                : "Job search"}
            </span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          sideOffset={6}
          collisionPadding={8}
          className="w-80 max-w-[calc(100vw-16px)] rounded-xl border border-gray-200 bg-white p-1 shadow-lg dark:border-white/10 dark:bg-[#0f1829]"
        >
          {current && (
            <SearchItem search={current} selected={!viewing} onSelect={() => onView(null)} />
          )}
          {past.length > 0 && (
            <>
              <DropdownMenuLabel className="px-3 pb-1 pt-2.5 text-[11px] font-semibold uppercase tracking-wide text-gray-400 dark:text-slate-500">
                Past searches
              </DropdownMenuLabel>
              <div className="max-h-64 overflow-y-auto">
                {past.map((search) => (
                  <SearchItem
                    key={search.id}
                    search={search}
                    selected={viewing?.id === search.id}
                    onSelect={() => onView(search)}
                  />
                ))}
              </div>
            </>
          )}
          <div className="my-1 border-t border-gray-100 dark:border-white/10" />
          {onShare && (
            <DropdownMenuItem className={`${itemClass} items-center`} onSelect={onShare}>
              <Share2 className="h-4 w-4" />
              Share {viewing ? "this search's" : "your"} radar…
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            className={`${itemClass} items-center font-medium text-teal-700 dark:text-teal-300`}
            onSelect={() => setStarting(true)}
          >
            <Rocket className="h-4 w-4" />
            Start a new search…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenuRoot>

      <StartSearchDialog
        open={starting}
        current={current}
        onOpenChange={setStarting}
        onStart={onStart}
      />
    </>
  );
};

const SearchItem = ({
  search,
  selected,
  onSelect,
}: {
  search: JobSearch;
  selected: boolean;
  onSelect: () => void;
}) => (
  <DropdownMenuItem className={itemClass} onSelect={onSelect}>
    {search.endedAt ? (
      <History className="mt-0.5 h-4 w-4 shrink-0 opacity-60" />
    ) : (
      <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-teal-500 mx-1" />
    )}
    <span className="min-w-0 flex-1">
      <span className="block truncate font-medium text-gray-800 dark:text-slate-100">
        {search.endedAt ? searchTitle(search) : search.name || "Current search"}
      </span>
      <span className="block truncate text-xs text-gray-500 dark:text-slate-400">
        {[
          search.endedAt ? (search.name ? searchPeriod(search) : null) : searchPeriod(search),
          plural(search.applicationCount),
          search.outcome ? OUTCOME_LABELS[search.outcome] : null,
        ]
          .filter(Boolean)
          .join(" · ")}
      </span>
    </span>
    {selected && <Check className="mt-0.5 h-4 w-4 shrink-0 text-teal-600 dark:text-teal-300" />}
  </DropdownMenuItem>
);

const StartSearchDialog = ({
  open,
  current,
  onOpenChange,
  onStart,
}: {
  open: boolean;
  current: JobSearch | null;
  onOpenChange: (open: boolean) => void;
  onStart: (input: { name?: string; outcome?: JobSearchOutcome }) => Promise<unknown>;
}) => {
  const [outcome, setOutcome] = useState<JobSearchOutcome | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setOutcome(null);
    setName("");
    setError(null);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onStart({ name: name.trim() || undefined, outcome: outcome ?? undefined });
      reset();
      onOpenChange(false);
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 409
          ? "A new search was just started. Refresh the page to see it."
          : "Couldn't start a new search. Check your connection and try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (busy) return;
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent>
        <form onSubmit={(event) => void submit(event)} noValidate>
          <DialogHeader>
            <DialogTitle>Start a new job search</DialogTitle>
            <DialogDescription>
              {current
                ? `Your current search (${searchPeriod(current)}, ${plural(current.applicationCount)}) moves to Past searches. Nothing is deleted: you can open it from this menu any time.`
                : "Your current applications move to Past searches. Nothing is deleted."}
            </DialogDescription>
          </DialogHeader>

          <fieldset className="mt-1">
            <legend className="mb-2 text-sm font-medium text-gray-700 dark:text-slate-200">
              How did it go? <span className="font-normal text-gray-400">(optional)</span>
            </legend>
            <div className="flex flex-wrap gap-2">
              {Object.values(JobSearchOutcome).map((value) => {
                const active = outcome === value;
                return (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setOutcome(active ? null : value)}
                    className={`cursor-pointer rounded-full border px-3 py-1.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 ${
                      active
                        ? "border-teal-600 bg-teal-600 text-white dark:border-teal-400 dark:bg-teal-400 dark:text-slate-900"
                        : "border-gray-200 text-gray-700 hover:border-teal-500/50 dark:border-white/15 dark:text-slate-200"
                    }`}
                  >
                    {OUTCOME_LABELS[value]}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <div className="mt-4">
            <Field label="Name for the new search (optional)">
              <Input
                aria-label="Name for the new search"
                placeholder="e.g. Front-end roles, spring 2027"
                maxLength={100}
                value={name}
                disabled={busy}
                onChange={(event) => setName(event.target.value)}
              />
            </Field>
          </div>

          {error && (
            <p
              role="alert"
              className="mt-3 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-700 dark:text-red-200"
            >
              {error}
            </p>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={() => {
                reset();
                onOpenChange(false);
              }}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={busy}>
              {busy ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Starting…
                </>
              ) : (
                "Start new search"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
