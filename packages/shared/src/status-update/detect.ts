import { ApplicationStatus } from "../types/application";

/** What a message says about an application. */
export const UPDATE_KINDS = ["rejected", "interview", "offer", "received", "other"] as const;
export type UpdateKind = (typeof UPDATE_KINDS)[number];

/** The status a kind of message moves the application to; null: no change. */
export const STATUS_FOR_KIND: Record<UpdateKind, ApplicationStatus | null> = {
  rejected: ApplicationStatus.REJECTED,
  interview: ApplicationStatus.INTERVIEW,
  offer: ApplicationStatus.OFFERED,
  received: null,
  other: null,
};

/** An interview mentioned in the message. Date and time are in the user's own time zone. */
export interface DetectedInterview {
  /** YYYY-MM-DD */
  date?: string;
  /** HH:mm (24h) */
  time?: string;
  /** e.g. "Technical interview" */
  name?: string;
  /** Video call or calendar booking link. */
  link?: string;
}

export interface DetectedUpdate {
  kind: UpdateKind;
  /** Hiring company, when the message names it. */
  company?: string;
  position?: string;
  interview?: DetectedInterview;
  /** The sentence that gives the news, as written. */
  quote?: string;
}

// Rules for when there's no AI (device-only accounts, AI not set up or failing).
// Checked in this order: a rejection often thanks you for the interview, and an
// interview invite often thanks you for applying.
const RULES: { kind: Exclude<UpdateKind, "other">; patterns: RegExp[] }[] = [
  {
    kind: "rejected",
    patterns: [
      /\bnot (?:to )?(?:be )?mov(?:e|ing) forward\b/i,
      /\b(?:decided|chosen|opted) to (?:move|go|proceed) (?:forward )?with (?:an?other|other|a different|different)\b/i,
      /\b(?:pursue|proceed with|move forward with|continue with) (?:an?other|other|different|more suitable) (?:candidates?|applicants?|profiles?)\b/i,
      /\b(?:will not|won't|will no longer) be (?:moving|proceeding|progressing|taking|continuing)\b/i,
      /\bdecided not to (?:proceed|move forward|continue|progress)\b/i,
      /\bregret to (?:inform|let you know|tell you)\b/i,
      /\b(?:unable|not able) to offer you\b/i,
      /\b(?:position|role|vacancy) has (?:now )?been filled\b/i,
      // Negated only: "you were selected for the final round" is good news.
      /\b(?:were not|was not|weren't|wasn't|have not been|haven't been|has not been|hasn't been) (?:selected|successful|shortlisted|chosen)\b/i,
      /\b(?:application|candidacy|interview) (?:was|has been|is|were) unsuccessful\b/i,
      /\bunsuccessful (?:on this occasion|at this time|this time)\b/i,
      /\bother candidates (?:whose|who|that)\b/i,
      /\bhelaas\b[\s\S]{0,200}\b(?:andere kandida|niet verder|afwijzen|afgewezen)/i,
      /\bleider\b[\s\S]{0,200}\b(?:absage|andere[nr]? (?:kandidat|bewerber)|nicht (?:weiter|berücksichtigen))/i,
    ],
  },
  {
    kind: "offer",
    patterns: [
      /\b(?:pleased|happy|delighted|excited|thrilled) to (?:extend|offer|make)\b[\s\S]{0,40}\boffer\b/i,
      /\b(?:pleased|happy|delighted|excited|thrilled) to offer you\b/i,
      /\b(?:extend|make) (?:you )?an? (?:formal |official |job )?offer\b/i,
      /\boffer (?:letter|of employment)\b/i,
      /\bcongratulations\b[\s\S]{0,120}\boffer\b/i,
    ],
  },
  {
    kind: "interview",
    patterns: [
      /\binvit(?:e|ing) you (?:to|for) (?:an? |the |our )?(?:\w+ )?(?:interview|call|chat|conversation|meeting|assessment|round|stage|conversation)\b/i,
      /\b(?:schedule|book|arrange|set up|plan) (?:an? |the |your |our )?(?:\w+ )?(?:interview|call|chat|meeting|conversation)\b/i,
      /\binterview (?:is )?(?:scheduled|confirmed|invitation|invite)\b/i,
      /\b(?:like|love|want) to (?:talk|speak|meet|chat) (?:with you|further|more)\b/i,
      /\b(?:move|moving|proceed|proceeding|invite you) (?:you )?(?:forward )?to the (?:next|following) (?:round|step|stage)\b/i,
      /\bcalendly\.com\/|\bcal\.com\/|\bgoodtime\.io\b/i,
    ],
  },
  {
    kind: "received",
    patterns: [
      /\b(?:received|receipt of) your application\b/i,
      /\bthank(?:s| you) for (?:applying|your application|your interest)\b/i,
      /\bapplication (?:has been )?(?:received|submitted)\b/i,
    ],
  },
];

const MEETING_LINK =
  /https?:\/\/(?:[\w-]+\.)*(?:zoom\.us\/j|meet\.google\.com|teams\.microsoft\.com|teams\.live\.com|calendly\.com|cal\.com|whereby\.com|goodtime\.io)[^\s<>"')\]]*/i;

/** The sentence around `index`, at most `max` characters. */
const sentenceAt = (text: string, index: number, max = 220) => {
  const before = text.slice(0, index);
  const start = Math.max(
    before.lastIndexOf(". ") + 1,
    before.lastIndexOf("! ") + 1,
    before.lastIndexOf("? ") + 1,
    before.lastIndexOf("\n") + 1,
  );
  const rest = text.slice(index);
  const endMatch = /[.!?](?=\s|$)|\n/.exec(rest);
  const end = endMatch ? index + endMatch.index + 1 : text.length;
  const sentence = text.slice(start, end).trim();
  return sentence.length > max ? `${sentence.slice(0, max - 1).trimEnd()}…` : sentence;
};

/**
 * What the message says, from wording rules (English, plus a few common Dutch
 * and German rejection phrases). Doesn't read dates or company names: the AI
 * does that, and matching uses the sender and the text.
 */
export const detectUpdateByRules = (text: string): DetectedUpdate => {
  for (const { kind, patterns } of RULES) {
    for (const pattern of patterns) {
      const match = pattern.exec(text);
      if (!match) continue;
      const update: DetectedUpdate = { kind, quote: sentenceAt(text, match.index) };
      if (kind === "interview") {
        const link = MEETING_LINK.exec(text)?.[0];
        if (link) update.interview = { link };
      }
      return update;
    }
  }
  return { kind: "other" };
};

type Raw = Record<string, unknown>;

const str = (value: unknown, max: number) => {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim().slice(0, max);
  return trimmed || undefined;
};

/** Validates an API/AI result (anything unexpected is dropped). */
export const toDetectedUpdate = (raw: unknown): DetectedUpdate | null => {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Raw;
  if (!(UPDATE_KINDS as readonly unknown[]).includes(r.kind)) return null;
  const update: DetectedUpdate = { kind: r.kind as UpdateKind };
  const company = str(r.company, 200);
  const position = str(r.position, 200);
  const quote = str(r.quote, 300);
  if (company) update.company = company;
  if (position) update.position = position;
  if (quote) update.quote = quote;
  if (typeof r.interview === "object" && r.interview !== null) {
    const i = r.interview as Raw;
    const date = str(i.date, 10);
    const time = str(i.time, 5);
    const link = str(i.link, 2048);
    const interview: DetectedInterview = {
      date: date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : undefined,
      time: time && /^([01]\d|2[0-3]):[0-5]\d$/.test(time) ? time : undefined,
      name: str(i.name, 120),
      link: link && /^https?:\/\//i.test(link) ? link : undefined,
    };
    if (Object.values(interview).some(Boolean)) {
      update.interview = Object.fromEntries(
        Object.entries(interview).filter(([, v]) => v),
      ) as DetectedInterview;
    }
  }
  return update;
};
