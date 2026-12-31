/**
 * Sharing a job search's radar: a picture to download, and a public link
 * (/r/<code>) whose preview shows it on LinkedIn, X or Threads. The picture
 * holds counts and each application's status and age only, plus the display
 * name and the offer's company when the user chooses to add them.
 */

/** Picture sizes: 1:1, 4:5, 16:9, and the link preview (1.91:1). */
export const SHARE_FORMATS = ["square", "portrait", "landscape", "link"] as const;
export type ShareFormat = (typeof SHARE_FORMATS)[number];

export const SHARE_THEMES = ["light", "dark"] as const;
export type ShareTheme = (typeof SHARE_THEMES)[number];

/** Longest display name the API accepts. */
export const SHARE_DISPLAY_NAME_MAX = 40;

export interface ShareOptions {
  theme: ShareTheme;
  /** Shown as "<name>'s job search". */
  displayName?: string;
  /** Name the company of the search's newest offer. */
  showOfferCompany?: boolean;
}

export interface ShareLink {
  code: string;
  /** The public page. */
  url: string;
  /** Its preview picture. */
  imageUrl: string;
  /** ISO date-time. */
  createdAt: string;
  /** Suggested post text. */
  text: string;
  theme: ShareTheme;
  displayName: string | null;
  offerCompany: string | null;
  /** Sharing again unchanged returned this existing link. */
  reused: boolean;
  /** False when the search changed since: sharing again makes a fresh link. */
  upToDate: boolean;
}

/** Where each network takes a link (and, for X and Threads, text) to post. */
export const shareIntentUrl = (
  network: "linkedin" | "x" | "threads",
  url: string,
  text: string,
): string => {
  const u = encodeURIComponent(url);
  const t = encodeURIComponent(text);
  switch (network) {
    // LinkedIn takes only the link; the post text comes from the page's tags.
    case "linkedin":
      return `https://www.linkedin.com/sharing/share-offsite/?url=${u}`;
    case "x":
      return `https://x.com/intent/tweet?text=${t}&url=${u}`;
    case "threads":
      return `https://www.threads.com/intent/post?text=${t}&url=${u}`;
  }
};
