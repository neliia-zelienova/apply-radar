import { forwardRef, useImperativeHandle, useRef, useState } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import {
  CsvImportError,
  applicationsToCsv,
  decodeText,
  draftProblems,
  draftToInput,
  findDuplicates,
  fromDateInputValue,
  getStatusLabel,
  parseApplicationsCsv,
  toDateInputValue,
  type Application,
  type CsvDraft,
  type CsvDuplicate,
  type CsvField,
  type CsvImport,
} from "@apply-radar/shared";
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  StatusBanner,
} from "@apply-radar/ui";

/**
 * CSV import and export in the extension: the same file format as the web
 * dashboard, with a basic preview (tick or untick rows; details are changed
 * after importing). Works for the account and for "Device only" data.
 */
export interface CsvToolsHandle {
  pickFile: () => void;
  /** "Choose a file" first (the file dialog needs a click on this page). */
  askForFile: () => void;
  exportFile: () => void;
}

interface CsvToolsProps {
  /** Applications to export: what the extension shows (current search, or this device). */
  list: () => Promise<Application[]>;
  /** Applications a row may repeat (for the account: every job search). */
  existing: () => Promise<Application[]>;
  /** Saves one application; throws with a message when it can't. */
  create: (app: Application) => Promise<unknown>;
  /** How many saves run at once. 1 for device storage, which rewrites the whole list. */
  parallel: number;
  /** After anything was imported, e.g. to reload the list. */
  onImported: () => void;
}

/** A file bigger than this isn't a list of job applications. */
const MAX_FILE_BYTES = 2 * 1024 * 1024;

const FIELD_LABELS: Record<CsvField, string> = {
  name: "Company",
  position: "Position",
  status: "Status",
  appliedDate: "Applied",
  url: "Link",
  description: "Summary",
  notes: "Notes",
  favorite: "Favorite",
  archived: "Archived",
};

interface Row {
  draft: CsvDraft;
  /** Kept for retries: sending the same id again can't make a second copy. */
  id: string;
  include: boolean;
  /** Can't be saved as it is (e.g. no company): never ticked. */
  problems: Partial<Record<CsvField, string>>;
  /** What it repeats: an application in Blipfer, or an earlier row of the file. */
  duplicate?: CsvDuplicate;
  /** Why saving it failed. */
  failed?: string;
}

type Step =
  | { name: "closed" }
  | { name: "pick" }
  | { name: "busy"; title: string; text: string }
  | { name: "error"; title: string; message: string }
  | { name: "preview"; fileName: string; file: CsvImport; rows: Row[]; imported: number }
  | { name: "importing"; fileName: string; file: CsvImport; rows: Row[]; done: number; total: number; imported: number }
  | { name: "done"; imported: number };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong. Try again.";

/** Saves text as a file in the browser's downloads. */
const download = (text: string, fileName: string) => {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const formatDay = (day: string) => {
  const date = new Date(fromDateInputValue(day));
  return Number.isNaN(date.getTime())
    ? "No date"
    : date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
};

const newApplication = (draft: CsvDraft, id: string): Application => {
  const input = draftToInput(draft);
  return {
    ...input,
    id,
    name: input.name ?? "",
    url: input.url ?? "",
    status: draft.status,
    archived: draft.archived,
    createdAt: input.createdAt ?? new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    interviews: [],
  };
};

/** Amber when Blipfer guessed or changed the value. */
const Value = ({ guessed, children }: { guessed: boolean; children: string }) => (
  <span
    className={
      guessed
        ? "rounded bg-amber-500/15 px-1 text-amber-800 dark:bg-amber-400/15 dark:text-amber-200"
        : undefined
    }
  >
    {children}
  </span>
);

const PreviewRow = ({
  row,
  disabled,
  onToggle,
}: {
  row: Row;
  disabled: boolean;
  onToggle: (include: boolean) => void;
}) => {
  const { draft, problems } = row;
  const blocked = Object.keys(problems).length > 0;
  const guessed = (field: CsvField) => !!draft.guessed[field];
  const company = draft.name.trim() || "No company";
  return (
    <li
      data-line={draft.line}
      className={`flex gap-3 border-b border-black/5 py-2 last:border-0 dark:border-white/10 ${
        blocked || row.failed ? "bg-red-500/[0.06]" : ""
      }`}
    >
      <div className="pt-0.5 pl-1">
        <Checkbox
          checked={row.include}
          disabled={disabled || blocked}
          onCheckedChange={onToggle}
          ariaLabel={`Import row ${draft.line}: ${company}`}
        />
      </div>
      <div className={`min-w-0 flex-1 text-sm ${row.include ? "" : "opacity-70"}`}>
        <p className="truncate">
          <span className="font-semibold">
            <Value guessed={guessed("name")}>{company}</Value>
          </span>
          {draft.position.trim() && (
            <>
              {" · "}
              <Value guessed={guessed("position")}>{draft.position.trim()}</Value>
            </>
          )}
        </p>
        <p className="text-xs text-gray-600 dark:text-slate-400">
          <Value guessed={guessed("status")}>{getStatusLabel(draft.status)}</Value>
          {" · "}
          <Value guessed={guessed("appliedDate")}>{formatDay(draft.appliedDate)}</Value>
          <span className="text-gray-400 dark:text-slate-500"> · row {draft.line}</span>
        </p>
        <ul className="mt-0.5 flex flex-col text-xs">
          {row.failed && <li className="text-red-600 dark:text-red-400">Not imported: {row.failed}</li>}
          {(Object.entries(problems) as [CsvField, string][]).map(([field, message]) => (
            <li key={field} className="text-red-600 dark:text-red-400">
              <span className="font-semibold">{FIELD_LABELS[field]}:</span> {message} Fix it in the
              file, or add it by hand.
            </li>
          ))}
          {(Object.entries(draft.guessed) as [CsvField, string][]).map(([field, reason]) => (
            <li key={field} className="text-amber-700 dark:text-amber-300">
              <span className="font-semibold">{FIELD_LABELS[field]}:</span> {reason}
            </li>
          ))}
          {row.duplicate && (
            <li className="text-gray-500 dark:text-slate-400">
              {row.duplicate.line
                ? `Repeats row ${row.duplicate.line} of this file, so it's unticked.`
                : `Already in Blipfer (${row.duplicate.company}), so it's unticked.`}{" "}
              Tick it to import it anyway.
            </li>
          )}
        </ul>
      </div>
    </li>
  );
};

export const CsvTools = forwardRef<CsvToolsHandle, CsvToolsProps>(function CsvTools(
  { list, existing, create, parallel, onImported },
  ref,
) {
  const inputRef = useRef<HTMLInputElement>(null);
  const stopRef = useRef(false);
  const [step, setStep] = useState<Step>({ name: "closed" });

  const exportFile = async () => {
    setStep({ name: "busy", title: "Export to CSV", text: "Getting your applications…" });
    try {
      const apps = await list();
      if (apps.length === 0) {
        setStep({ name: "error", title: "Export to CSV", message: "There are no applications to export yet." });
        return;
      }
      download(applicationsToCsv(apps), `blipfer-applications-${toDateInputValue(new Date())}.csv`);
      setStep({ name: "closed" });
    } catch (error) {
      setStep({ name: "error", title: "Export to CSV", message: `Couldn't export: ${messageOf(error)}` });
    }
  };

  useImperativeHandle(ref, () => ({
    pickFile: () => inputRef.current?.click(),
    askForFile: () => setStep({ name: "pick" }),
    exportFile: () => void exportFile(),
  }));

  const read = async (file: File) => {
    setStep({ name: "busy", title: "Import from CSV", text: `Reading ${file.name}…` });
    try {
      if (file.size > MAX_FILE_BYTES) {
        throw new CsvImportError("The file is over 2 MB. Is it the right one? Export it again as CSV.");
      }
      const parsed = parseApplicationsCsv(decodeText(await file.arrayBuffer()), toDateInputValue(new Date()));
      const duplicates = findDuplicates(parsed.drafts, await existing());
      setStep({
        name: "preview",
        fileName: file.name,
        file: parsed,
        imported: 0,
        rows: parsed.drafts.map((draft) => {
          const problems = draftProblems(draft);
          return {
            draft,
            id: crypto.randomUUID(),
            problems,
            include: Object.keys(problems).length === 0 && !duplicates.has(draft.line),
            duplicate: duplicates.get(draft.line),
          };
        }),
      });
    } catch (error) {
      setStep({ name: "error", title: "Import from CSV", message: messageOf(error) });
    }
  };

  const toggle = (line: number, include: boolean) =>
    setStep((current) =>
      current.name === "preview"
        ? { ...current, rows: current.rows.map((row) => (row.draft.line === line ? { ...row, include } : row)) }
        : current,
    );

  const runImport = async () => {
    if (step.name !== "preview") return;
    const queue = step.rows.filter((row) => row.include);
    const failures = new Map<number, string>();
    let done = 0;
    stopRef.current = false;
    setStep({ ...step, name: "importing", done: 0, total: queue.length });

    const worker = async () => {
      // Stop is checked before taking a row: a row taken is a row sent.
      while (!stopRef.current) {
        const row = queue.shift();
        if (!row) break;
        try {
          await create(newApplication(row.draft, row.id));
        } catch (error) {
          failures.set(row.draft.line, messageOf(error));
        }
        done++;
        setStep((current) => (current.name === "importing" ? { ...current, done } : current));
      }
    };
    await Promise.all(Array.from({ length: parallel }, worker));

    // Sent rows leave the list unless they failed; rows not sent (stopped) stay ticked.
    const sent = new Set(
      step.rows.filter((row) => row.include && !queue.includes(row)).map((row) => row.draft.line),
    );
    const imported = step.imported + [...sent].filter((line) => !failures.has(line)).length;
    const rest = step.rows
      .filter((row) => !sent.has(row.draft.line) || failures.has(row.draft.line))
      .map((row) => ({ ...row, failed: failures.get(row.draft.line) }));
    if (imported > step.imported) onImported();
    setStep(
      rest.some((row) => row.include)
        ? { name: "preview", fileName: step.fileName, file: step.file, rows: rest, imported }
        : { name: "done", imported },
    );
  };

  const close = () => {
    if (step.name !== "importing") setStep({ name: "closed" });
  };

  const isList = step.name === "preview" || step.name === "importing";

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values"
        className="hidden"
        aria-label="CSV file to import"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void read(file);
        }}
      />
      <Dialog open={step.name !== "closed"} onOpenChange={(open) => !open && close()}>
        <DialogContent
          className={isList ? "flex max-w-lg! flex-col overflow-hidden!" : undefined}
          onInteractOutside={(event) => isList && event.preventDefault()}
          onEscapeKeyDown={(event) => step.name === "importing" && event.preventDefault()}
        >
          {step.name === "pick" && (
            <>
              <DialogHeader>
                <DialogTitle>Import from CSV</DialogTitle>
                <DialogDescription>
                  Choose the CSV file with your applications. You'll see every row before anything
                  is saved.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button variant="secondary" size="sm" onClick={close}>
                  Cancel
                </Button>
                <Button size="sm" onClick={() => inputRef.current?.click()}>
                  Choose a file
                </Button>
              </DialogFooter>
            </>
          )}
          {step.name === "busy" && (
            <>
              <DialogHeader>
                <DialogTitle>{step.title}</DialogTitle>
              </DialogHeader>
              <p className="flex items-center gap-2 text-sm text-gray-600 dark:text-slate-300">
                <Loader2 className="h-4 w-4 animate-spin" />
                {step.text}
              </p>
            </>
          )}
          {step.name === "error" && (
            <>
              <DialogHeader>
                <DialogTitle>{step.title}</DialogTitle>
              </DialogHeader>
              <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                {step.message}
              </p>
              <DialogFooter>
                {step.title === "Import from CSV" && (
                  <Button variant="secondary" size="sm" onClick={() => inputRef.current?.click()}>
                    Choose another file
                  </Button>
                )}
                <Button size="sm" onClick={close}>
                  OK
                </Button>
              </DialogFooter>
            </>
          )}
          {step.name === "done" && (
            <>
              <DialogHeader>
                <DialogTitle>Import from CSV</DialogTitle>
              </DialogHeader>
              <StatusBanner tone="success">{plural(step.imported, "application")} imported.</StatusBanner>
              <DialogFooter>
                <Button size="sm" onClick={close}>
                  Done
                </Button>
              </DialogFooter>
            </>
          )}
          {isList && <Preview step={step} onToggle={toggle} />}
          {isList && (
            <DialogFooter>
              {step.name === "importing" ? (
                <Button variant="secondary" size="sm" onClick={() => (stopRef.current = true)}>
                  Stop
                </Button>
              ) : (
                <>
                  <Button variant="secondary" size="sm" onClick={close}>
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    disabled={!step.rows.some((row) => row.include)}
                    onClick={() => void runImport()}
                  >
                    Import {plural(step.rows.filter((row) => row.include).length, "application")}
                  </Button>
                </>
              )}
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
});

const Preview = ({
  step,
  onToggle,
}: {
  step: Extract<Step, { name: "preview" | "importing" }>;
  onToggle: (line: number, include: boolean) => void;
}) => {
  const { rows, file } = step;
  const importing = step.name === "importing";
  const blocked = rows.filter((row) => Object.keys(row.problems).length > 0).length;
  const duplicates = rows.filter((row) => row.duplicate && !row.include).length;
  const guessed = rows.filter((row) => Object.keys(row.draft.guessed).length > 0).length;
  const read = (Object.entries(file.columns) as [CsvField, string][])
    .map(([field, header]) => (header === FIELD_LABELS[field] ? header : `${FIELD_LABELS[field]} (“${header}”)`))
    .join(", ");

  return (
    <>
      <DialogHeader>
        <DialogTitle>Import from CSV</DialogTitle>
        <DialogDescription>
          {step.fileName}: {plural(rows.length, "row")}. Each ticked row becomes a new application;
          change details afterwards in the list.
        </DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-0.5 text-xs text-gray-500 dark:text-slate-400">
        <p>
          <span className="font-semibold text-gray-700 dark:text-slate-300">Read:</span> {read}.
        </p>
        {file.ignored.length > 0 && (
          <p>
            <span className="font-semibold text-gray-700 dark:text-slate-300">Not imported:</span>{" "}
            {file.ignored.join(", ")}.
          </p>
        )}
        {!file.columns.status && <p>No status column: every row starts as Applied.</p>}
        {!file.columns.appliedDate && <p>No date column: every row is dated today.</p>}
      </div>
      {step.imported > 0 && !importing && (
        <div className="mt-2">
          <StatusBanner tone="success">
            {plural(step.imported, "application")} imported. The rows below weren't.
          </StatusBanner>
        </div>
      )}
      <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 border-y border-black/5 py-1.5 text-xs dark:border-white/10">
        {importing ? (
          <span className="flex items-center gap-1.5 font-medium">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Importing {step.done} of {step.total}…
          </span>
        ) : (
          <span className="font-medium">{plural(rows.filter((row) => row.include).length, "row")} to import</span>
        )}
        {duplicates > 0 && <span className="text-gray-500 dark:text-slate-400">{plural(duplicates, "duplicate")}</span>}
        {guessed > 0 && (
          <span className="flex items-center gap-1 text-amber-700 dark:text-amber-300">
            <AlertTriangle className="h-3 w-3" />
            {plural(guessed, "row")} with guessed values
          </span>
        )}
        {blocked > 0 && <span className="text-red-600 dark:text-red-400">{plural(blocked, "row")} can't be imported</span>}
      </p>
      <ul className="-mx-2 min-h-0 flex-1 overflow-y-auto px-2" aria-label="Rows in the file">
        {rows.map((row) => (
          <PreviewRow
            key={row.draft.line}
            row={row}
            disabled={importing}
            onToggle={(include) => onToggle(row.draft.line, include)}
          />
        ))}
      </ul>
    </>
  );
};
