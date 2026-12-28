import {
  forwardRef,
  memo,
  useCallback,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AlertTriangle, ChevronDown, ChevronUp, FileUp, Loader2, Upload } from "lucide-react";
import {
  APPLICATION_STATUSES,
  CsvImportError,
  decodeText,
  draftProblems,
  draftToInput,
  findDuplicates,
  getStatusLabel,
  parseApplicationsCsv,
  toDateInputValue,
  type ApplicationStatus,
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
  Input,
  StatusBanner,
  Textarea,
  fieldClasses,
} from "@apply-radar/ui";
import { api } from "../api";

/** A file bigger than this isn't a list of job applications. */
const MAX_FILE_BYTES = 2 * 1024 * 1024;
/** Requests sent at the same time while importing. */
const PARALLEL = 4;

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

/** A row of the preview. */
interface Row {
  draft: CsvDraft;
  include: boolean;
  /** What it repeats: an application in Blipfer, or an earlier row of the file. */
  duplicate?: CsvDuplicate;
  /** Fields the user edited: their guess is no longer highlighted. */
  edited: Partial<Record<CsvField, true>>;
  /** Why the last import of this row failed. */
  failed?: string;
}

type Step =
  | { name: "closed" }
  | { name: "reading"; fileName: string }
  | { name: "error"; fileName: string; message: string }
  | { name: "preview"; fileName: string; file: CsvImport; rows: Row[]; imported: number }
  | { name: "importing"; fileName: string; file: CsvImport; rows: Row[]; done: number; total: number; imported: number }
  | { name: "done"; imported: number };

/** Guesses still worth a look: the ones the user hasn't edited. */
const openGuesses = (row: Row) =>
  (Object.entries(row.draft.guessed) as [CsvField, string][]).filter(([field]) => !row.edited[field]);

const needsLook = (row: Row) =>
  row.include ? openGuesses(row).length > 0 || Object.keys(draftProblems(row.draft)).length > 0 || !!row.failed : !!row.duplicate;

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong. Try again.";

// ---------------------------------------------------------------- one row

const MiniLabel = ({ children }: { children: ReactNode }) => (
  <span className="text-[11px] font-medium text-gray-500 lg:hidden dark:text-slate-400">{children}</span>
);

/** A field of a row. Its label shows only on narrow screens (wide ones have column labels), unless `labelled`. */
const Cell = ({
  label,
  labelled = false,
  className,
  children,
}: {
  label: string;
  labelled?: boolean;
  className?: string;
  children: ReactNode;
}) => (
  <div className={`flex min-w-0 flex-col gap-1 ${className ?? ""}`}>
    {labelled ? (
      <span className="text-[11px] font-medium text-gray-500 dark:text-slate-400">{label}</span>
    ) : (
      <MiniLabel>{label}</MiniLabel>
    )}
    {children}
  </div>
);

const PreviewRow = memo(function PreviewRow({
  row,
  onChange,
}: {
  row: Row;
  onChange: (line: number, update: (row: Row) => Row) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const { draft } = row;
  const problems = row.include ? draftProblems(draft) : {};
  const guesses = openGuesses(row);
  const guessed = (field: CsvField) => !row.edited[field] && !!draft.guessed[field];

  const set = <K extends CsvField>(field: K, value: CsvDraft[K]) =>
    onChange(draft.line, (r) => ({
      ...r,
      draft: { ...r.draft, [field]: value },
      edited: { ...r.edited, [field]: true },
      failed: undefined,
    }));
  const text = (field: "name" | "position" | "url" | "description" | "notes") => ({
    value: draft[field],
    onChange: (event: { target: { value: string } }) => set(field, event.target.value),
    invalid: !!problems[field],
    warning: guessed(field),
    title: problems[field] ?? (guessed(field) ? draft.guessed[field] : undefined),
  });
  const moreGuessed = guessed("description") || guessed("notes") || guessed("favorite") || guessed("archived");
  const moreProblems = !!problems.notes || !!problems.description;

  return (
    <li
      data-line={draft.line}
      className={`rounded-2xl border p-3 transition-opacity ${
        row.include ? "" : "opacity-60"
      } ${
        Object.keys(problems).length > 0 || row.failed
          ? "border-red-500/40 dark:border-red-400/40"
          : "border-black/5 dark:border-white/10"
      }`}
    >
      <div className="grid grid-cols-2 items-end gap-2 lg:grid-cols-[2.25rem_minmax(0,1.2fr)_minmax(0,1.2fr)_8.5rem_9.5rem_minmax(0,1.3fr)_2.5rem] lg:items-center">
        <div className="col-span-2 flex items-center gap-2 lg:col-span-1 lg:flex-col lg:gap-0.5">
          <Checkbox
            checked={row.include}
            onCheckedChange={(include) => onChange(draft.line, (r) => ({ ...r, include }))}
            ariaLabel={`Import row ${draft.line}`}
          />
          <span className="text-[11px] tabular-nums text-gray-400 dark:text-slate-500">{draft.line}</span>
          {row.duplicate && (
            <span className="text-xs font-medium text-gray-500 lg:hidden dark:text-slate-400">
              {row.duplicate.line ? "Repeated row" : "Already in Blipfer"}
            </span>
          )}
        </div>
        <Cell label="Company" className="col-span-2 sm:col-span-1">
          <Input aria-label={`Company, row ${draft.line}`} className="h-9 text-sm" {...text("name")} />
        </Cell>
        <Cell label="Position" className="col-span-2 sm:col-span-1">
          <Input aria-label={`Position, row ${draft.line}`} className="h-9 text-sm" {...text("position")} />
        </Cell>
        <Cell label="Status">
          <select
            aria-label={`Status, row ${draft.line}`}
            value={draft.status}
            title={guessed("status") ? draft.guessed.status : undefined}
            onChange={(event) => set("status", event.target.value as ApplicationStatus)}
            className={`h-9 w-full cursor-pointer px-2.5 text-sm ${fieldClasses({ warning: guessed("status") })}`}
          >
            {APPLICATION_STATUSES.map((status) => (
              <option key={status} value={status}>
                {getStatusLabel(status)}
              </option>
            ))}
          </select>
        </Cell>
        <Cell label="Applied">
          <Input
            type="date"
            aria-label={`Applied, row ${draft.line}`}
            className="h-9 px-2.5 text-sm"
            value={draft.appliedDate}
            onChange={(event) => set("appliedDate", event.target.value)}
            invalid={!!problems.appliedDate}
            warning={guessed("appliedDate")}
            title={problems.appliedDate ?? (guessed("appliedDate") ? draft.guessed.appliedDate : undefined)}
          />
        </Cell>
        <Cell label="Link" className="col-span-2 lg:col-span-1">
          <Input aria-label={`Link, row ${draft.line}`} className="h-9 text-sm" placeholder="No link" {...text("url")} />
        </Cell>
        <div className="col-span-2 flex justify-end lg:col-span-1">
          <button
            type="button"
            onClick={() => setExpanded((open) => !open)}
            aria-expanded={expanded}
            aria-label={`${expanded ? "Hide" : "Show"} notes and more, row ${draft.line}`}
            title="Notes, summary, favorite, archived"
            className={`header-icon-button relative h-9 w-9 ${
              moreProblems ? "text-red-600 dark:text-red-400" : moreGuessed ? "text-amber-600 dark:text-amber-400" : ""
            }`}
          >
            {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            {(draft.notes || draft.description) && !expanded && (
              <span aria-hidden className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-current" />
            )}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:pl-[2.75rem]">
          <Cell label="Summary" labelled>
            <Textarea aria-label={`Summary, row ${draft.line}`} className="min-h-20 text-sm" {...text("description")} />
          </Cell>
          <Cell label="Notes" labelled>
            <Textarea aria-label={`Notes, row ${draft.line}`} className="min-h-20 text-sm" {...text("notes")} />
          </Cell>
          <div className="flex flex-wrap gap-4 text-sm text-gray-700 sm:col-span-2 dark:text-slate-300">
            {(["favorite", "archived"] as const).map((field) => (
              <label
                key={field}
                className={`flex cursor-pointer items-center gap-2 rounded-lg px-1 ${guessed(field) ? "bg-amber-500/10" : ""}`}
                title={guessed(field) ? draft.guessed[field] : undefined}
              >
                <Checkbox
                  checked={draft[field]}
                  onCheckedChange={(value) => set(field, value)}
                  ariaLabel={`${FIELD_LABELS[field]}, row ${draft.line}`}
                />
                {FIELD_LABELS[field]}
              </label>
            ))}
          </div>
        </div>
      )}

      {/* Why: visible right away, not only on hover. */}
      {(row.duplicate || guesses.length > 0 || Object.keys(problems).length > 0 || row.failed) && (
        <ul className="mt-2 flex flex-col gap-0.5 text-xs lg:pl-[2.75rem]">
          {row.duplicate && (
            <li className="text-gray-500 dark:text-slate-400">
              {row.duplicate.line
                ? `Repeats row ${row.duplicate.line} of this file, so it's not imported.`
                : `Already in Blipfer (${row.duplicate.company}), so it's not imported.`}{" "}
              Tick it to import it anyway.
            </li>
          )}
          {row.failed && <li className="text-red-600 dark:text-red-400">Not imported: {row.failed}</li>}
          {(Object.entries(problems) as [CsvField, string][]).map(([field, message]) => (
            <li key={field} className="text-red-600 dark:text-red-400">
              <span className="font-semibold">{FIELD_LABELS[field]}:</span> {message}
            </li>
          ))}
          {row.include &&
            guesses
              .filter(([field]) => !problems[field])
              .map(([field, message]) => (
                <li key={field} className="text-amber-700 dark:text-amber-300">
                  <span className="font-semibold">{FIELD_LABELS[field]}:</span> {message}
                </li>
              ))}
        </ul>
      )}
    </li>
  );
});

// ---------------------------------------------------------------- the dialog

export interface ImportCsvHandle {
  /** Opens the file picker; call it from a click. */
  pickFile: () => void;
}

/**
 * Import from CSV: pick a file, check and edit every row (guessed values in
 * amber, problems in red), then each row becomes a new application in the
 * current search. Rows already in Blipfer start unticked.
 */
export const ImportCsv = forwardRef<ImportCsvHandle, { onImported: () => void }>(function ImportCsv(
  { onImported },
  ref,
) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<Step>({ name: "closed" });
  // "Only rows to check": the rows that needed a look when it was switched on.
  // Fixed then, so a row being fixed doesn't vanish mid-edit.
  const [toCheck, setToCheck] = useState<Set<number> | null>(null);
  const stopRef = useRef(false);

  useImperativeHandle(ref, () => ({ pickFile: () => inputRef.current?.click() }), []);

  const read = async (file: File) => {
    setToCheck(null);
    setStep({ name: "reading", fileName: file.name });
    try {
      if (file.size > MAX_FILE_BYTES) {
        throw new CsvImportError("The file is over 2 MB. Is it the right one? Export it again as CSV.");
      }
      const parsed = parseApplicationsCsv(decodeText(await file.arrayBuffer()), toDateInputValue(new Date()));
      // Every search, so a job applied to in an earlier search is found too.
      const existing = await api.applications.list("all");
      const duplicates = findDuplicates(parsed.drafts, existing);
      setStep({
        name: "preview",
        fileName: file.name,
        file: parsed,
        imported: 0,
        rows: parsed.drafts.map((draft) => ({
          draft,
          include: !duplicates.has(draft.line),
          duplicate: duplicates.get(draft.line),
          edited: {},
        })),
      });
    } catch (error) {
      setStep({ name: "error", fileName: file.name, message: messageOf(error) });
    }
  };

  const updateRow = useCallback((line: number, update: (row: Row) => Row) => {
    setStep((current) =>
      current.name === "preview"
        ? { ...current, rows: current.rows.map((row) => (row.draft.line === line ? update(row) : row)) }
        : current,
    );
  }, []);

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
          await api.applications.create(draftToInput(row.draft));
        } catch (error) {
          failures.set(row.draft.line, messageOf(error));
        }
        done++;
        setStep((current) => (current.name === "importing" ? { ...current, done } : current));
      }
    };
    await Promise.all(Array.from({ length: PARALLEL }, worker));

    // Rows not sent (stopped) stay ticked; sent ones leave the list unless they failed.
    const sent = new Set(
      step.rows.filter((row) => row.include && !queue.includes(row)).map((row) => row.draft.line),
    );
    const imported = step.imported + [...sent].filter((line) => !failures.has(line)).length;
    const rest = step.rows
      .filter((row) => !sent.has(row.draft.line) || failures.has(row.draft.line))
      .map((row) => ({ ...row, failed: failures.get(row.draft.line) }));
    if (imported > step.imported) onImported();
    // Show every row again: a failed row may not be among the ones the filter kept.
    setToCheck(null);
    setStep(
      rest.some((row) => row.include)
        ? { name: "preview", fileName: step.fileName, file: step.file, rows: rest, imported }
        : { name: "done", imported },
    );
  };

  const close = () => {
    if (step.name === "importing") return;
    setStep({ name: "closed" });
  };

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void read(file);
        }}
      />
      <Dialog open={step.name !== "closed"} onOpenChange={(open) => !open && close()}>
        <DialogContent
          className={step.name === "preview" || step.name === "importing" ? "max-w-6xl!" : "max-w-md"}
          // The preview holds edits: only Cancel (or Done) closes it.
          onInteractOutside={(event) => event.preventDefault()}
          onEscapeKeyDown={(event) => {
            if (step.name === "preview" || step.name === "importing") event.preventDefault();
          }}
        >
          <DialogBody step={step} toCheck={toCheck} setToCheck={setToCheck} onChange={updateRow} />
          <DialogFooter>
            {step.name === "importing" ? (
              <Button variant="secondary" size="sm" onClick={() => (stopRef.current = true)}>
                Stop
              </Button>
            ) : step.name === "preview" ? (
              <PreviewActions
                rows={step.rows}
                onCancel={close}
                onPickAnother={() => inputRef.current?.click()}
                onImport={() => void runImport()}
              />
            ) : step.name === "error" ? (
              <>
                <Button variant="secondary" size="sm" onClick={close}>
                  Close
                </Button>
                <Button size="sm" onClick={() => inputRef.current?.click()}>
                  <FileUp className="h-4 w-4" />
                  Choose another file
                </Button>
              </>
            ) : step.name === "done" ? (
              <Button size="sm" onClick={close}>
                Done
              </Button>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
});

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const PreviewActions = ({
  rows,
  onCancel,
  onPickAnother,
  onImport,
}: {
  rows: Row[];
  onCancel: () => void;
  onPickAnother: () => void;
  onImport: () => void;
}) => {
  const included = rows.filter((row) => row.include);
  const blocked = included.filter((row) => Object.keys(draftProblems(row.draft)).length > 0).length;
  return (
    <div className="flex w-full flex-wrap items-center justify-end gap-2">
      {blocked > 0 && (
        <span className="mr-auto text-xs text-red-600 dark:text-red-400">
          Fix or untick {plural(blocked, "row")} in red first.
        </span>
      )}
      <Button variant="ghost" size="sm" onClick={onPickAnother}>
        Other file
      </Button>
      <Button variant="secondary" size="sm" onClick={onCancel}>
        Cancel
      </Button>
      <Button size="sm" disabled={included.length === 0 || blocked > 0} onClick={onImport}>
        <Upload className="h-4 w-4" />
        Import {plural(included.length, "application")}
      </Button>
    </div>
  );
};

const DialogBody = ({
  step,
  toCheck,
  setToCheck,
  onChange,
}: {
  step: Step;
  toCheck: Set<number> | null;
  setToCheck: (lines: Set<number> | null) => void;
  onChange: (line: number, update: (row: Row) => Row) => void;
}) => {
  if (step.name === "closed") return null;
  if (step.name === "reading") {
    return (
      <DialogHeader>
        <DialogTitle>Import from CSV</DialogTitle>
        <DialogDescription className="flex items-center gap-2">
          <Loader2 className="h-4 w-4 animate-spin" /> Reading {step.fileName}…
        </DialogDescription>
      </DialogHeader>
    );
  }
  if (step.name === "error") {
    return (
      <>
        <DialogHeader>
          <DialogTitle>Import from CSV</DialogTitle>
          <DialogDescription>{step.fileName}</DialogDescription>
        </DialogHeader>
        <div className="mt-3">
          <StatusBanner tone="error">{step.message}</StatusBanner>
        </div>
      </>
    );
  }
  if (step.name === "done") {
    return (
      <DialogHeader>
        <DialogTitle>Import from CSV</DialogTitle>
        <DialogDescription>
          {plural(step.imported, "application")} added to your current job search.
        </DialogDescription>
      </DialogHeader>
    );
  }
  return <Preview step={step} toCheck={toCheck} setToCheck={setToCheck} onChange={onChange} />;
};

const Preview = ({
  step,
  toCheck,
  setToCheck,
  onChange,
}: {
  step: Extract<Step, { name: "preview" | "importing" }>;
  toCheck: Set<number> | null;
  setToCheck: (lines: Set<number> | null) => void;
  onChange: (line: number, update: (row: Row) => Row) => void;
}) => {
  const { rows, file } = step;
  const importing = step.name === "importing";
  const included = rows.filter((row) => row.include).length;
  const checkCount = rows.filter(needsLook).length;
  const duplicates = rows.filter((row) => row.duplicate).length;
  const shown = useMemo(
    () => (toCheck ? rows.filter((row) => toCheck.has(row.draft.line)) : rows),
    [rows, toCheck],
  );
  const read = (Object.entries(file.columns) as [CsvField, string][])
    .map(([field, header]) => (header === FIELD_LABELS[field] ? header : `${FIELD_LABELS[field]} (“${header}”)`))
    .join(", ");

  return (
    <>
      <DialogHeader>
        <DialogTitle>Import from CSV</DialogTitle>
        <DialogDescription>
          {step.fileName}: {plural(rows.length, "row")}. Check them, change anything, then import: each
          ticked row becomes an application in your current job search.
        </DialogDescription>
      </DialogHeader>

      <div className="mt-3 flex flex-col gap-1 text-xs text-gray-500 dark:text-slate-400">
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
        <div className="mt-3">
          <StatusBanner tone="success">
            {plural(step.imported, "application")} imported. The rows below weren't: fix them and import
            again, or cancel.
          </StatusBanner>
        </div>
      )}

      <div className="sticky -top-6 z-10 -mx-6 mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-black/5 bg-white px-6 py-2 text-sm dark:border-white/10 dark:bg-[#0f1829]">
        {importing ? (
          <span className="flex items-center gap-2 font-medium text-gray-700 dark:text-slate-300">
            <Loader2 className="h-4 w-4 animate-spin" />
            Importing {step.done} of {step.total}…
          </span>
        ) : (
          <>
            <span className="font-medium text-gray-900 dark:text-slate-100">{plural(included, "row")} to import</span>
            {duplicates > 0 && (
              <span className="text-gray-500 dark:text-slate-400">{plural(duplicates, "duplicate")}</span>
            )}
            {checkCount > 0 && (
              <span className="flex items-center gap-1 text-amber-700 dark:text-amber-300">
                <AlertTriangle className="h-3.5 w-3.5" />
                {plural(checkCount, "row")} to check
              </span>
            )}
            <label className="ml-auto flex cursor-pointer items-center gap-2 text-gray-600 dark:text-slate-300">
              <Checkbox
                checked={toCheck !== null}
                onCheckedChange={(on) =>
                  setToCheck(on ? new Set(rows.filter(needsLook).map((row) => row.draft.line)) : null)
                }
                ariaLabel="Show only rows to check"
              />
              Only rows to check
            </label>
          </>
        )}
      </div>

      {/* Column labels (wide screens; on narrow ones each field has its own). */}
      <div
        aria-hidden
        className="mt-3 hidden grid-cols-[2.25rem_minmax(0,1.2fr)_minmax(0,1.2fr)_8.5rem_9.5rem_minmax(0,1.3fr)_2.5rem] gap-2 px-3 text-[11px] font-semibold uppercase tracking-wider text-gray-500 lg:grid dark:text-slate-400"
      >
        <span />
        <span>Company</span>
        <span>Position</span>
        <span>Status</span>
        <span>Applied</span>
        <span>Link</span>
        <span />
      </div>
      <fieldset disabled={importing} className="mt-2">
        <legend className="sr-only">Rows to import</legend>
        <ul className="flex flex-col gap-2">
          {shown.map((row) => (
            <PreviewRow key={row.draft.line} row={row} onChange={onChange} />
          ))}
        </ul>
        {shown.length === 0 && (
          <p className="py-6 text-center text-sm text-gray-500 dark:text-slate-400">Nothing left to check.</p>
        )}
      </fieldset>
    </>
  );
};
