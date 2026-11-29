/**
 * A message the user wants to check for news about an application (a
 * rejection, an interview invite, an offer): the text they selected, or the
 * open email / page, read in their own browser tab.
 */
export interface MessageSnapshot {
  url: string;
  /** Page title, without email addresses (mail clients put the user's own there). */
  title: string;
  /** The selected text, or the open message, or the page's main text. */
  text: string;
  /** Whether `text` is what the user selected. */
  fromSelection: boolean;
  /** Mail pages (Gmail): subject of the open message. */
  subject?: string;
  /** Mail pages (Gmail): who sent the open message. */
  sender?: { name?: string; email?: string };
}

/** Upper bound for the text we keep (one email is far shorter). */
export const MESSAGE_TEXT_LIMIT = 15_000;

/**
 * Runs **inside the page** via `chrome.scripting.executeScript({ func })`.
 * Chrome serializes the function source, so it must be self-contained:
 * no imports, no outer variables, no helpers defined outside it.
 *
 * Gmail: reads the newest open message, its subject and sender (Gmail's class
 * names; elsewhere, or if they change, the page's main text is used).
 */
export function captureMessageSnapshot(): MessageSnapshot {
  const limit = 15_000; // keep in sync with MESSAGE_TEXT_LIMIT
  const clean = (value: string) =>
    value
      .replace(/[ \t ]+/g, " ")
      .replace(/\s*\n\s*/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  const shown = (el: Element) => (el as HTMLElement).offsetParent !== null;
  const last = (selector: string) => {
    const all = Array.from(document.querySelectorAll<HTMLElement>(selector)).filter(shown);
    return all[all.length - 1];
  };

  const range = window.getSelection()?.rangeCount ? window.getSelection()!.getRangeAt(0) : null;
  const selection = clean(window.getSelection()?.toString() || "");
  const body = last(".a3s"); // Gmail: message body
  // Text selected outside the open message isn't from its sender.
  const fromMessage = !selection || (!!body && !!range && body.contains(range.commonAncestorContainer));
  const senderEl = fromMessage ? last("span.gD[email], h3 span[email]") : undefined; // Gmail: sender
  const subject = fromMessage
    ? document.querySelector("h2.hP")?.textContent?.trim() || undefined
    : undefined;

  let text = selection;
  if (!text && body) text = clean(body.innerText || "");
  if (!text) {
    const main = document.querySelector("main, [role='main'], article") as HTMLElement | null;
    const mainText = main ? clean(main.innerText || "") : "";
    text = mainText.length >= 200 ? mainText : clean(document.body?.innerText || "");
  }

  const senderName =
    senderEl?.getAttribute("name") || senderEl?.textContent?.trim() || undefined;
  const senderEmail = senderEl?.getAttribute("email") || undefined;

  return {
    url: location.href,
    // "Subject - me@example.com - Gmail" -> "Subject - Gmail"
    title: (document.title || "")
      .replace(/\s*-?\s*[^\s@]+@[^\s@]+\s*/g, " ")
      .replace(/\s+/g, " ")
      .trim(),
    text: text.slice(0, limit),
    fromSelection: !!selection,
    subject,
    sender: senderName || senderEmail ? { name: senderName, email: senderEmail } : undefined,
  };
}
