import type { Application } from "../types/application";

/** Legal forms and filler at the end of company names ("Acme B.V.", "Globex Inc"). */
const LEGAL_SUFFIXES = new Set([
  "inc", "llc", "ltd", "limited", "gmbh", "bv", "nv", "corp", "corporation", "co",
  "company", "plc", "ag", "sa", "sas", "srl", "spa", "oy", "ab", "as", "aps", "pty",
  "group", "holding", "holdings", "se", "kg", "lp", "llp",
]);

/** "Acme B.V." -> "acme", "Café & Co" -> "cafe and" -> "cafe". */
export const normalizeCompany = (name: string): string => {
  const tokens = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ")
    .replace(/\b([a-z])\.([a-z])\.?/g, "$1$2") // b.v. -> bv
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  while (tokens.length > 1 && (LEGAL_SUFFIXES.has(tokens[tokens.length - 1]) || tokens[tokens.length - 1] === "and")) {
    tokens.pop();
  }
  return tokens.join(" ");
};

/** Job boards, applicant tracking systems and mail providers: never the company itself. */
const NOT_A_COMPANY = new Set([
  "greenhouse", "greenhouse-mail", "lever", "ashbyhq", "ashby", "workday", "myworkday",
  "myworkdayjobs", "smartrecruiters", "linkedin", "indeed", "glassdoor", "teamtailor",
  "recruitee", "personio", "workable", "bamboohr", "jobvite", "icims", "successfactors",
  "taleo", "breezy", "breezyhr", "jazzhr", "jazz", "join", "homerun", "pinpointhq",
  "rippling", "gem", "hirehive", "comeet", "dover", "wellfound", "otta", "welcometothejungle",
  "gmail", "googlemail", "google", "outlook", "hotmail", "live", "yahoo", "icloud", "me",
  "proton", "protonmail", "mail", "email", "sendgrid", "mailgun", "amazonses", "calendly",
]);

/** ATS hosts where the company is the first path segment (boards.greenhouse.io/acme). */
const PATH_ATS = /(?:^|\.)(?:greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|join\.com|homerun\.co)$/;
/** ATS hosts where the company is the subdomain (acme.teamtailor.com). */
const SUBDOMAIN_ATS = /\.(?:teamtailor\.com|recruitee\.com|myworkdayjobs\.com|bamboohr\.com|breezy\.hr|personio\.(?:de|com)|jobs\.personio\.de|applytojob\.com|hire\.trakstar\.com)$/;

const SECOND_LEVEL = new Set(["co", "com", "org", "net", "ac", "gov", "edu"]);

/** "jobs.mail.acme.co.uk" -> "acme". Null for job boards and mail providers. */
const domainKey = (host: string): string | null => {
  const parts = host.toLowerCase().replace(/^www\./, "").split(".").filter(Boolean);
  if (parts.length < 2) return null;
  let index = parts.length - 2;
  if (parts.length > 2 && SECOND_LEVEL.has(parts[index])) index -= 1;
  const key = parts[index];
  return key && !NOT_A_COMPANY.has(key) ? key : null;
};

/** Company keys in a job link: its domain, or the company part of an ATS link. */
const urlKeys = (url: string): string[] => {
  try {
    const { hostname, pathname } = new URL(url);
    const keys = new Set<string>();
    const own = domainKey(hostname);
    if (own) keys.add(own);
    if (SUBDOMAIN_ATS.test(hostname)) {
      const sub = hostname.split(".")[0];
      if (sub && sub !== "www" && sub !== "jobs") keys.add(sub.replace(/-/g, ""));
    }
    if (PATH_ATS.test(hostname)) {
      const segment = pathname.split("/").filter(Boolean)[0];
      if (segment && !["o", "jobs", "j", "p"].includes(segment)) keys.add(segment.toLowerCase().replace(/-/g, ""));
    }
    return [...keys];
  } catch {
    return [];
  }
};

/** Sender display name without the ATS/team part ("Acme Talent Team", "Jane via Greenhouse"). */
const cleanSenderName = (name: string) =>
  name
    .replace(/\bvia\b.*$/i, "")
    .replace(/\b(?:hiring|recruit(?:ing|ment|er)?|talent(?: acquisition)?|careers?|jobs?|people|hr|team|no-?reply|notifications?)\b/gi, " ")
    .trim();

/** Whole-word, whitespace-insensitive "contains" on normalized strings. */
const containsWords = (haystack: string, needle: string) =>
  needle.length >= 2 && ` ${haystack} `.includes(` ${needle} `);

export interface MatchSignals {
  /** Company named in the message (AI). */
  company?: string;
  /** Position named in the message (AI). */
  position?: string;
  sender?: { name?: string; email?: string };
  subject?: string;
  /** The message text. */
  text?: string;
}

export interface ApplicationMatch {
  application: Application;
  /** Higher is better; 40+ is a likely match. */
  score: number;
}

/** Below this, an application isn't offered as a match. */
export const MATCH_THRESHOLD = 40;

const wordsOf = (value: string) => new Set(normalizeCompany(value).split(" ").filter((w) => w.length > 2));

/**
 * The user's applications the message is likely about, best first: by the
 * company the AI read, the sender's name and email domain, the subject and the
 * text, with the position as a tie-breaker (several roles at one company).
 */
export const matchApplications = (
  applications: readonly Application[],
  signals: MatchSignals,
): ApplicationMatch[] => {
  const company = signals.company ? normalizeCompany(signals.company) : "";
  const senderName = signals.sender?.name ? normalizeCompany(cleanSenderName(signals.sender.name)) : "";
  const senderDomain = signals.sender?.email?.includes("@")
    ? domainKey(signals.sender.email.split("@").pop() ?? "")
    : null;
  const subject = signals.subject ? normalizeCompany(signals.subject) : "";
  // Long texts: the name is usually near the top or in the signature.
  const text = signals.text ? normalizeCompany(signals.text.slice(0, 8000)) : "";
  const positionWords = signals.position ? wordsOf(signals.position) : new Set<string>();

  const matches = applications.map((application) => {
    const key = normalizeCompany(application.name);
    if (!key) return { application, score: 0 };
    const compact = key.replace(/ /g, "");
    // "Northwind Labs" also answers to northwind.com.
    const first = key.split(" ")[0];
    const keys = new Set([compact, ...(first.length >= 4 ? [first] : []), ...urlKeys(application.url)]);
    let score = 0;

    if (company) {
      const companyCompact = company.replace(/ /g, "");
      if (companyCompact === compact) score += 100;
      else if (containsWords(company, key) || containsWords(key, company)) score += 70;
    }
    if (senderDomain && keys.has(senderDomain)) score += 80;
    if (senderName && (containsWords(senderName, key) || senderName.replace(/ /g, "") === compact)) score += 60;
    if (subject && containsWords(subject, key)) score += 50;
    if (text && key.length >= 3 && containsWords(text, key)) score += 40;

    if (score > 0) {
      if (positionWords.size && application.position) {
        const own = wordsOf(application.position);
        const shared = [...positionWords].filter((w) => own.has(w)).length;
        score += Math.round((20 * shared) / Math.max(positionWords.size, own.size));
      }
      if (!application.archived) score += 5;
    }
    return { application, score };
  });

  return matches
    .filter((m) => m.score >= MATCH_THRESHOLD)
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.application.createdAt.localeCompare(a.application.createdAt),
    );
};
