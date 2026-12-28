import { ApplicationStatus, type Application } from "../types/application";
import type { ApplicationInput } from "../api/client";
import { parseCsv, toCsv } from "../utils/csv";
import { fromDateInputValue, toDateInputValue } from "../utils/date";
import { getStatusLabel } from "../utils/status";

/*
 * Applications to and from CSV files, for spreadsheets and other trackers.
 * Import never sends ids: every row becomes a new application, and rows that
 * are already in Blipfer are found by their link (or company and position).
 */

/** Limits of the API (CreateApplicationDto), checked before anything is sent. */
export const CSV_LIMITS = { name: 200, position: 200, description: 1000, notes: 500, url: 2048 } as const;
/** More rows than this in one file is refused (one request per row). */
export const CSV_MAX_ROWS = 1000;

/** Characters the API refuses in a company or position name. */
const UNSAFE_NAME = /[<>{}[\]\\|`]/;

// ---------------------------------------------------------------- export

/** The export's columns, in order. "Job search" is added when exporting all searches. */
const EXPORT_HEADERS = [
  "Company",
  "Position",
  "Status",
  "Applied",
  "Link",
  "Summary",
  "Notes",
  "Favorite",
  "Archived",
  "Interviews",
] as const;

const yesNo = (value: boolean | undefined) => (value ? "yes" : "no");

const pad = (n: number) => String(n).padStart(2, "0");

/** Local `YYYY-MM-DD HH:MM`, like a spreadsheet shows it. */
const localDateTime = (iso: string) => {
  const date = new Date(iso);
  return `${toDateInputValue(date)} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

/** Interviews as text, one per line: when · name · link · notes. Export only. */
const interviewsText = (app: Application) =>
  [...(app.interviews ?? [])]
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))
    .map((interview) =>
      [localDateTime(interview.scheduledAt), interview.name, interview.locationLink, interview.notes]
        .map((part) => part?.replace(/\s+/g, " ").trim())
        .filter(Boolean)
        .join(" · "),
    )
    .join("\n");

/**
 * CSV for applications, oldest first. `jobSearchName` adds a "Job search"
 * column (when exporting every search).
 */
export const applicationsToCsv = (
  applications: Application[],
  jobSearchName?: (app: Application) => string,
): string => {
  const headers: string[] = [...EXPORT_HEADERS, ...(jobSearchName ? ["Job search"] : [])];
  const rows = [...applications]
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((app) => [
      app.name,
      app.position ?? "",
      getStatusLabel(app.status),
      toDateInputValue(app.createdAt),
      app.url,
      app.description ?? "",
      app.notes ?? "",
      yesNo(app.favorite),
      yesNo(app.archived),
      interviewsText(app),
      ...(jobSearchName ? [jobSearchName(app)] : []),
    ]);
  return toCsv([headers, ...rows]);
};

// ---------------------------------------------------------------- import

/** What can be imported from a row. */
export type CsvField =
  | "name"
  | "position"
  | "status"
  | "appliedDate"
  | "url"
  | "description"
  | "notes"
  | "favorite"
  | "archived";

/** A row ready to review: every value as the form shows it. */
export interface CsvDraft {
  /** Line in the file (the header is line 1). */
  line: number;
  name: string;
  position: string;
  status: ApplicationStatus;
  /** `YYYY-MM-DD`. */
  appliedDate: string;
  url: string;
  description: string;
  notes: string;
  favorite: boolean;
  archived: boolean;
  /**
   * Values Blipfer had to guess or change, with why: shown highlighted until
   * the user edits them.
   */
  guessed: Partial<Record<CsvField, string>>;
}

export interface CsvImport {
  /** Recognized columns: field → the header it was read from. */
  columns: Partial<Record<CsvField, string>>;
  /** Headers that aren't imported (unknown, or Interviews / Job search). */
  ignored: string[];
  drafts: CsvDraft[];
}

/** Why a file can't be imported at all. */
export class CsvImportError extends Error {}

/** Header → field, after lowercasing and dropping everything but letters and digits. */
const HEADER_ALIASES: Record<string, CsvField> = {
  company: "name",
  companyname: "name",
  employer: "name",
  organization: "name",
  organisation: "name",
  name: "name",
  position: "position",
  title: "position",
  jobtitle: "position",
  role: "position",
  job: "position",
  jobposition: "position",
  status: "status",
  stage: "status",
  state: "status",
  applicationstatus: "status",
  applied: "appliedDate",
  dateapplied: "appliedDate",
  applieddate: "appliedDate",
  appliedon: "appliedDate",
  applicationdate: "appliedDate",
  date: "appliedDate",
  created: "appliedDate",
  createdat: "appliedDate",
  link: "url",
  url: "url",
  joblink: "url",
  joburl: "url",
  posting: "url",
  jobposting: "url",
  website: "url",
  summary: "description",
  description: "description",
  jobdescription: "description",
  notes: "notes",
  note: "notes",
  comments: "notes",
  comment: "notes",
  favorite: "favorite",
  favourite: "favorite",
  starred: "favorite",
  star: "favorite",
  archived: "archived",
  archive: "archived",
};

const headerKey = (header: string) => header.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Status words → status (lowercase, single spaces). */
const STATUS_WORDS: Record<string, ApplicationStatus> = {
  applied: ApplicationStatus.PENDING,
  pending: ApplicationStatus.PENDING,
  sent: ApplicationStatus.PENDING,
  submitted: ApplicationStatus.PENDING,
  waiting: ApplicationStatus.PENDING,
  "no reply": ApplicationStatus.PENDING,
  new: ApplicationStatus.PENDING,
  interview: ApplicationStatus.INTERVIEW,
  interviewing: ApplicationStatus.INTERVIEW,
  interviews: ApplicationStatus.INTERVIEW,
  screening: ApplicationStatus.INTERVIEW,
  "phone screen": ApplicationStatus.INTERVIEW,
  "in progress": ApplicationStatus.INTERVIEW,
  offer: ApplicationStatus.OFFERED,
  offered: ApplicationStatus.OFFERED,
  accepted: ApplicationStatus.OFFERED,
  hired: ApplicationStatus.OFFERED,
  rejected: ApplicationStatus.REJECTED,
  declined: ApplicationStatus.REJECTED,
  "not selected": ApplicationStatus.REJECTED,
  closed: ApplicationStatus.REJECTED,
};

const TRUE_WORDS = new Set(["yes", "y", "true", "1", "x", "✓", "✔", "★"]);
const FALSE_WORDS = new Set(["no", "n", "false", "0", ""]);

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** `YYYY-MM-DD` if those numbers are a real day, else null. */
const calendarDay = (year: number, month: number, day: number): string | null => {
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
    ? `${year}-${pad(month)}-${pad(day)}`
    : null;
};

type DateRead = { value: string; note?: string } | null;

/**
 * A date as `YYYY-MM-DD`. Understands 2026-12-01 (with or without a time),
 * 2026/12/01, 01.12.2026, 1 Dec 2026, Dec 1, 2026, and 1/12/2026 or 12/1/2026.
 * For slashes, `dayFirst` says which is which (null: the file doesn't tell, so
 * the result carries a note to check it).
 */
const readDate = (raw: string, dayFirst: boolean | null): DateRead => {
  const text = raw.trim();
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T].*)?$/.exec(text);
  if (m) {
    if (/[T ]\d{1,2}:\d{2}/.test(text) && /(Z|[+-]\d{2}:?\d{2})$/.test(text)) {
      // A full date-time with a zone: the local day it falls on.
      const date = new Date(text);
      if (!Number.isNaN(date.getTime())) return { value: toDateInputValue(date) };
    }
    const value = calendarDay(+m[1], +m[2], +m[3]);
    return value ? { value } : null;
  }
  m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(text);
  if (m) {
    const value = calendarDay(+m[3], +m[2], +m[1]);
    return value ? { value } : null;
  }
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  if (m) {
    const [a, b, year] = [+m[1], +m[2], +m[3]];
    const first = dayFirst ?? (a > 12 ? true : b > 12 ? false : null);
    const value = first === false ? calendarDay(year, a, b) : calendarDay(year, b, a);
    if (!value) return null;
    return first === null && a !== b
      ? { value, note: `Read as day/month (${a} ${MONTHS[b - 1]}). Check it isn't month/day.` }
      : { value };
  }
  m = /^(\d{1,2})\s+([a-z]+)\.?,?\s+(\d{4})$/i.exec(text) ?? null;
  const named = m
    ? { day: +m[1], month: m[2], year: +m[3] }
    : (() => {
        const n = /^([a-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})$/i.exec(text);
        return n ? { day: +n[2], month: n[1], year: +n[3] } : null;
      })();
  if (named) {
    const month = MONTHS.indexOf(named.month.slice(0, 3).toLowerCase()) + 1;
    const value = month ? calendarDay(named.year, month, named.day) : null;
    return value ? { value } : null;
  }
  return null;
};

/** Whether a file's d/m/yyyy dates put the day first: true, false, or null (can't tell). */
const slashOrder = (values: string[]): boolean | null => {
  for (const value of values) {
    const m = /^(\d{1,2})\/(\d{1,2})\/\d{4}$/.exec(value.trim());
    if (m && +m[1] > 12) return true;
    if (m && +m[2] > 12) return false;
  }
  return null;
};

/** Company or position without the characters the API refuses. */
export const cleanCsvName = (value: string) =>
  value
    .replace(/\s*\|\s*/g, " – ")
    .replace(/[[{<]/g, "(")
    .replace(/[\]}>]/g, ")")
    .replace(/[\\`]/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** Text cut to `max` characters at a word, with an ellipsis. */
const shorten = (text: string, max: number) => {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
};

/** A link the API will accept (with or without https://), or null. */
/** A domain label: letters (any script), digits and inner hyphens. */
const LABEL = /^[a-z0-9\u00a1-\uffff](?:[a-z0-9\u00a1-\uffff-]{0,61}[a-z0-9\u00a1-\uffff])?$/i;
/** Top-level domain: 2+ letters, or punycode. */
const TLD = /^(?:[a-z\u00a1-\u00a8\u00aa-\ud7ff\uf900-\ufdcf\ufdf0-\uffef]{2,}|xn--[a-z0-9-]{2,})$/i;
const IPV4 = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;

/**
 * A link the API accepts (class-validator IsUrl, no protocol required):
 * http(s) or none (the API also takes ftp: not a job link), a real domain with a TLD (no underscores) or an IPv4
 * address, no spaces. Checked on the text itself, not on what URL() makes of
 * it (URL turns "1.5" into 1.0.0.5).
 */
export const looksLikeLink = (value: string) => {
  if (!value || /\s/.test(value)) return false;
  const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(value);
  if (scheme && !/^https?$/i.test(scheme[1])) return false;
  // "mailto:…" and the like (but not "example.com:8080").
  if (!scheme && /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(value)) return false;
  const rest = scheme ? value.slice(scheme[0].length) : value;
  if (rest.startsWith("/")) return false;
  const authority = rest.split(/[/?#]/, 1)[0];
  const port = /:(\d{1,5})$/.exec(authority);
  if (port && Number(port[1]) > 65535) return false;
  const host = authority.slice(authority.lastIndexOf("@") + 1).replace(/:\d{1,5}$/, "");
  if (IPV4.test(host)) return true;
  const labels = host.split(".");
  return labels.length >= 2 && labels.every((label) => LABEL.test(label)) && TLD.test(labels[labels.length - 1]);
};

/**
 * Reads a CSV file into drafts to review. Throws CsvImportError when the file
 * can't be used at all (empty, no company column, too many rows).
 * `today` is the date given to rows without one (`YYYY-MM-DD`).
 */
export const parseApplicationsCsv = (text: string, today: string): CsvImport => {
  const [headerRow, ...rows] = parseCsv(text);
  if (!headerRow || rows.length === 0) {
    throw new CsvImportError("The file has no rows to import. The first line should be the column names.");
  }
  if (rows.length > CSV_MAX_ROWS) {
    throw new CsvImportError(
      `The file has ${rows.length} rows; up to ${CSV_MAX_ROWS} can be imported at once. Split it into smaller files.`,
    );
  }

  const columns: Partial<Record<CsvField, string>> = {};
  const index: Partial<Record<CsvField, number>> = {};
  const ignored: string[] = [];
  headerRow.forEach((header, i) => {
    const field = HEADER_ALIASES[headerKey(header)];
    if (field && index[field] === undefined) {
      index[field] = i;
      columns[field] = header.trim();
    } else if (header.trim()) ignored.push(header.trim());
  });
  if (index.name === undefined) {
    throw new CsvImportError(
      'No company column found. Name one of the columns "Company" (or "Employer", "Organization").',
    );
  }

  const cellOf = (row: string[], field: CsvField) => {
    const i = index[field];
    return i === undefined ? "" : (row[i] ?? "").trim();
  };
  const dayFirst = slashOrder(rows.map((row) => cellOf(row, "appliedDate")));

  const drafts = rows.map((row, i): CsvDraft => {
    const guessed: CsvDraft["guessed"] = {};
    const text = (field: CsvField) => cellOf(row, field);

    const readName = (field: "name" | "position") => {
      const raw = text(field).replace(/\s+/g, " ");
      let value = UNSAFE_NAME.test(raw) ? cleanCsvName(raw) : raw;
      if (value !== raw) guessed[field] = `Changed from “${raw}”: Blipfer doesn't allow | < > { } [ ] \\ or \`.`;
      if (value.length > CSV_LIMITS[field]) {
        value = shorten(value, CSV_LIMITS[field]);
        guessed[field] = `Shortened to ${CSV_LIMITS[field]} characters.`;
      }
      return value;
    };

    const readStatus = () => {
      const raw = text("status");
      if (index.status === undefined) return ApplicationStatus.PENDING;
      const key = raw.toLowerCase().replace(/[\s_-]+/g, " ").trim();
      // Our labels and synonyms, or the API's names (PENDING, OFFERED…).
      const status =
        STATUS_WORDS[key] ??
        Object.values(ApplicationStatus).find((value) => value === raw.toUpperCase());
      if (status) return status;
      guessed.status = raw ? `“${raw}” isn't a Blipfer status, so it's Applied.` : "No status, so it's Applied.";
      return ApplicationStatus.PENDING;
    };

    const readApplied = () => {
      if (index.appliedDate === undefined) return today;
      const raw = text("appliedDate");
      const read = raw ? readDate(raw, dayFirst) : null;
      if (read?.note) guessed.appliedDate = read.note;
      if (read) return read.value;
      guessed.appliedDate = raw ? `Couldn't read “${raw}” as a date, so it's today.` : "No date, so it's today.";
      return today;
    };

    const readUrl = () => {
      const raw = text("url");
      if (!raw) return "";
      if (raw.length <= CSV_LIMITS.url && looksLikeLink(raw)) return raw;
      guessed.url = `“${shorten(raw, 80)}” isn't a link, so it was left out.`;
      return "";
    };

    const readLong = (field: "description" | "notes") => {
      const raw = text(field);
      if (raw.length <= CSV_LIMITS[field]) return raw;
      guessed[field] = `Shortened to ${CSV_LIMITS[field]} characters (it had ${raw.length}).`;
      return shorten(raw, CSV_LIMITS[field]);
    };

    const readFlag = (field: "favorite" | "archived") => {
      const raw = text(field).toLowerCase();
      if (TRUE_WORDS.has(raw)) return true;
      if (!FALSE_WORDS.has(raw)) guessed[field] = `“${text(field)}” isn't yes or no, so it's no.`;
      return false;
    };

    return {
      line: i + 2,
      name: readName("name"),
      position: readName("position"),
      status: readStatus(),
      appliedDate: readApplied(),
      url: readUrl(),
      description: readLong("description"),
      notes: readLong("notes"),
      favorite: readFlag("favorite"),
      archived: readFlag("archived"),
      guessed,
    };
  });

  return { columns, ignored, drafts };
};

/**
 * What stops a draft from being imported, by field (empty when it's fine).
 * Run on every edit: guessed values are fine, these aren't.
 */
export const draftProblems = (draft: CsvDraft): Partial<Record<CsvField, string>> => {
  const problems: Partial<Record<CsvField, string>> = {};
  if (!draft.name.trim()) problems.name = "Enter the company.";
  else if (UNSAFE_NAME.test(draft.name)) problems.name = "Remove | < > { } [ ] \\ and `.";
  else if (draft.name.length > CSV_LIMITS.name) problems.name = `Up to ${CSV_LIMITS.name} characters.`;
  if (UNSAFE_NAME.test(draft.position)) problems.position = "Remove | < > { } [ ] \\ and `.";
  else if (draft.position.length > CSV_LIMITS.position) problems.position = `Up to ${CSV_LIMITS.position} characters.`;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.appliedDate)) problems.appliedDate = "Enter a date.";
  const url = draft.url.trim();
  if (url.length > CSV_LIMITS.url) problems.url = `Up to ${CSV_LIMITS.url} characters.`;
  else if (url && !looksLikeLink(url)) problems.url = "Enter a link, like https://jobs.example.com/123.";
  if (draft.description.trim().length > CSV_LIMITS.description) {
    problems.description = `Up to ${CSV_LIMITS.description} characters.`;
  }
  if (draft.notes.trim().length > CSV_LIMITS.notes) problems.notes = `Up to ${CSV_LIMITS.notes} characters.`;
  return problems;
};

/** The request body for a draft: a new application in the current search. */
export const draftToInput = (draft: CsvDraft): ApplicationInput => ({
  name: draft.name.trim(),
  position: draft.position.trim(),
  status: draft.status,
  createdAt: fromDateInputValue(draft.appliedDate),
  url: draft.url.trim(),
  description: draft.description.trim(),
  notes: draft.notes.trim(),
  favorite: draft.favorite,
  archived: draft.archived,
});

/** A link reduced to what identifies the page: no scheme, www, trailing slash, hash or tracking. */
const linkKey = (url: string) => {
  const text = url.trim();
  if (!text) return "";
  try {
    const parsed = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
    for (const key of [...parsed.searchParams.keys()]) {
      if (/^(utm_|ref$|source$|trk|gh_src$)/i.test(key)) parsed.searchParams.delete(key);
    }
    const query = parsed.searchParams.toString();
    return `${parsed.hostname.replace(/^www\./, "").toLowerCase()}${parsed.pathname.replace(/\/+$/, "")}${query ? `?${query}` : ""}`;
  } catch {
    return text.toLowerCase();
  }
};

const nameKey = (name: string, position: string) =>
  `${name.trim().toLowerCase().replace(/\s+/g, " ")}|${position.trim().toLowerCase().replace(/\s+/g, " ")}`;

/** What a row repeats: an application in Blipfer, or an earlier row of the same file (`line`). */
export interface CsvDuplicate {
  company: string;
  line?: number;
}

/**
 * Finds drafts that are already in Blipfer (or earlier in the same file): the
 * same link, or, for a draft without a link, the same company and position.
 * Returns line → what it repeats.
 */
export const findDuplicates = (drafts: CsvDraft[], existing: Application[]): Map<number, CsvDuplicate> => {
  const byLink = new Map<string, CsvDuplicate>();
  const byName = new Map<string, CsvDuplicate>();
  const remember = (url: string, name: string, position: string, match: CsvDuplicate) => {
    const link = linkKey(url);
    if (link) byLink.set(link, match);
    byName.set(nameKey(name, position), match);
  };
  for (const app of existing) remember(app.url, app.name, app.position ?? "", { company: app.name });

  const duplicates = new Map<number, CsvDuplicate>();
  for (const draft of drafts) {
    // A row without a company can't be imported: it can't be what a later row repeats.
    if (!draft.name.trim()) continue;
    const link = linkKey(draft.url);
    // With a link, only the link counts (the same role can be posted twice).
    const match = link ? byLink.get(link) : byName.get(nameKey(draft.name, draft.position));
    if (match) duplicates.set(draft.line, match);
    else remember(draft.url, draft.name, draft.position, { company: draft.name.trim(), line: draft.line });
  }
  return duplicates;
};
