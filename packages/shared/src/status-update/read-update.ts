import type { Application } from "../types/application";
import { detectUpdateByRules, type DetectedUpdate } from "./detect";
import { matchApplications, type ApplicationMatch } from "./match";
import type { MessageSnapshot } from "./message-snapshot";

/** What the API's AI reader gets (`api.applications.detectStatus`). */
export interface DetectStatusInput {
  url: string;
  title: string;
  text: string;
  /** "Name <email>", when the page shows who sent the message. */
  sender?: string;
  subject?: string;
  /** Now (ISO) and the user's IANA time zone, for "next Tuesday at 3pm". */
  now: string;
  timeZone: string;
}

export type DetectStatus = (input: DetectStatusInput) => Promise<DetectedUpdate | null>;

export interface StatusUpdateRead {
  update: DetectedUpdate;
  /** The user's applications it's likely about, best first (may be empty). */
  matches: ApplicationMatch[];
  /** Shown on the review card: how it was read. */
  notice: string;
  source: "ai" | "rules";
}

const hasStatus = (error: unknown, status: number) =>
  typeof error === "object" && error !== null && (error as { status?: unknown }).status === status;

const senderLine = (sender: MessageSnapshot["sender"]) => {
  if (!sender) return undefined;
  if (sender.name && sender.email) return `${sender.name} <${sender.email}>`;
  return sender.name || sender.email;
};

/**
 * A message (selected text or an open email) -> what it says about an
 * application, and which of the user's applications it's about. Saves nothing:
 * the user reviews it first.
 *
 * With `detectStatus` (signed in with Google), the AI reads the news, the
 * company and any interview date; otherwise, or when the AI fails, wording
 * rules read the news and the sender / text find the company.
 */
export const readStatusUpdate = async (
  snapshot: MessageSnapshot,
  applications: readonly Application[],
  detectStatus?: DetectStatus | null,
  now: Date = new Date(),
): Promise<StatusUpdateRead> => {
  let update: DetectedUpdate | null = null;
  let source: StatusUpdateRead["source"] = "rules";
  let notice = "Read on this device (no AI). Check it before saving.";

  if (detectStatus && snapshot.text) {
    try {
      update = await detectStatus({
        url: snapshot.url,
        title: snapshot.title,
        text: snapshot.text,
        sender: senderLine(snapshot.sender),
        subject: snapshot.subject,
        now: now.toISOString(),
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
      });
      if (update) {
        source = "ai";
        notice = "Read with AI. Check it before saving.";
      }
    } catch (error) {
      notice = hasStatus(error, 503)
        ? "Read on this device (AI isn't set up). Check it before saving."
        : "AI couldn't read this, so it was read on this device. Check it before saving.";
    }
  }

  update ??= detectUpdateByRules(snapshot.text);
  const matches = matchApplications(applications, {
    company: update.company,
    position: update.position,
    sender: snapshot.sender,
    subject: snapshot.subject,
    text: snapshot.text,
  });
  return { update, matches, notice, source };
};

/** Local date (YYYY-MM-DD) and time (HH:mm) -> ISO, or undefined if either is missing/invalid. */
export const localDateTimeToIso = (date?: string, time?: string): string | undefined => {
  if (!date || !time) return undefined;
  const value = new Date(`${date}T${time}:00`);
  return Number.isNaN(value.getTime()) ? undefined : value.toISOString();
};
