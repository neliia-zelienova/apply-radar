import { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import {
  applicationsToCsv,
  searchTitle,
  toDateInputValue,
  type JobSearch,
} from "@apply-radar/shared";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  StatusBanner,
} from "@apply-radar/ui";
import { api } from "../api";

type Scope = "search" | "all";

/** Saves text as a file in the browser's downloads. */
const download = (text: string, fileName: string) => {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  // After the click has started the download.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

/**
 * "Export to CSV": the applications of the search on screen (current or past),
 * or of every search, archived ones included, for Excel or Google Sheets.
 */
export const ExportCsvDialog = ({
  open,
  onOpenChange,
  viewing,
  searches,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The past search on screen; null for the current one. */
  viewing: JobSearch | null;
  /** Every job search, for the "Job search" column. */
  searches: JobSearch[];
}) => {
  const [scope, setScope] = useState<Scope>("search");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const exportCsv = async () => {
    setBusy(true);
    setError(null);
    try {
      const applications = await api.applications.list(
        scope === "all" ? "all" : (viewing?.id ?? "current"),
      );
      const names = new Map(searches.map((search) => [search.id, searchTitle(search)]));
      const csv = applicationsToCsv(
        applications,
        scope === "all" ? (app) => (app.jobSearchId && names.get(app.jobSearchId)) || "" : undefined,
      );
      const day = toDateInputValue(new Date());
      download(csv, scope === "all" ? `blipfer-all-searches-${day}.csv` : `blipfer-applications-${day}.csv`);
      onOpenChange(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't export your applications. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const options: { value: Scope; title: string; text: string }[] = [
    {
      value: "search",
      title: viewing ? "This past search" : "This job search",
      text: viewing ? searchTitle(viewing) : "The applications on your dashboard now.",
    },
    { value: "all", title: "All job searches", text: "Everything, with a Job search column." },
  ];

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (busy) return;
        if (!next) setError(null);
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Export to CSV</DialogTitle>
          <DialogDescription>
            A file for Excel, Google Sheets or another tracker: company, position, status, date
            applied, link, notes and interviews. Archived applications are included.
          </DialogDescription>
        </DialogHeader>

        <fieldset className="mt-2">
          <legend className="sr-only">What to export</legend>
          <div className="flex flex-col gap-2">
            {options.map((option) => {
              const active = scope === option.value;
              return (
                <label
                  key={option.value}
                  className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors ${
                    active
                      ? "border-teal-500/50 bg-teal-500/[0.07] dark:border-teal-400/40"
                      : "border-black/10 hover:border-black/20 dark:border-white/12 dark:hover:border-white/20"
                  }`}
                >
                  <input
                    type="radio"
                    name="export-scope"
                    value={option.value}
                    checked={active}
                    onChange={() => setScope(option.value)}
                    className="mt-1 accent-teal-600"
                  />
                  <span>
                    <span className="block text-sm font-semibold text-gray-900 dark:text-slate-100">
                      {option.title}
                    </span>
                    <span className="block text-xs text-gray-500 dark:text-slate-400">{option.text}</span>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>

        {error && (
          <div className="mt-3">
            <StatusBanner tone="error">{error}</StatusBanner>
          </div>
        )}

        <DialogFooter>
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button size="sm" disabled={busy} onClick={() => void exportCsv()}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            Download CSV
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
