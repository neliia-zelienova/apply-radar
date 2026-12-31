import about from "./about.md?raw";
import aiAgents from "./ai-agents.md?raw";
import extension from "./extension.md?raw";
import privacy from "./privacy.md?raw";
import terms from "./terms.md?raw";
import { config } from "../config";

/**
 * The store links for extension.md's Install section. They come from the same
 * settings as the "Get extension" button (VITE_CHROME_WEB_STORE_URL,
 * VITE_EDGE_ADDONS_URL), so a store link is set in one place.
 */
const storeLinks = () => {
  const { chrome, edge } = config.extensionStores;
  const links = [
    chrome && `- **Chrome, Brave, Vivaldi, Arc, Opera:** [Chrome Web Store](<${chrome}>)`,
    edge && `- **Microsoft Edge:** [Edge Add-ons](<${edge}>)`,
  ].filter(Boolean);
  return links.length ? links.join("\n") : "Search for Blipfer in your browser's extension store.";
};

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
  extension: { title: "The Blipfer extension", body: extension.replace("{{store-links}}", storeLinks()) },
  "ai-agents": { title: "Use Blipfer with AI agents", body: aiAgents },
  privacy: { title: "Privacy Policy", body: privacy },
  terms: { title: "Terms of Service", body: terms },
} as const;

export type PageSlug = keyof typeof PAGES;
