import about from "./about.md?raw";
import aiAgents from "./ai-agents.md?raw";
import extension from "./extension.md?raw";
import privacy from "./privacy.md?raw";
import terms from "./terms.md?raw";

/**
 * The public text pages. Each body is a Markdown file next to this one, built
 * into the site: change a page by editing its file (reviewed in a PR, live
 * with the next web deploy). A new page is one file, one entry here and one
 * route in App.tsx.
 *
 * /privacy and /terms are linked from the Google OAuth consent screen and the
 * store listings: when what the app collects or where it's sent changes,
 * update privacy.md and its "Last updated" date.
 */
export const PAGES = {
  about: { title: "About Blipfer", body: about },
  extension: { title: "The Blipfer extension", body: extension },
  "ai-agents": { title: "Use Blipfer with AI agents", body: aiAgents },
  privacy: { title: "Privacy Policy", body: privacy },
  terms: { title: "Terms of Service", body: terms },
} as const;

export type PageSlug = keyof typeof PAGES;
