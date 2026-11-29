import {
  captureMessageSnapshot,
  MESSAGE_TEXT_LIMIT,
  type MessageSnapshot,
} from "@apply-radar/shared";

/**
 * "Update application status" from the context menu: reads the selected text,
 * or the open email / page, in the user's own tab (access comes from the menu
 * click, via activeTab), and hands it to the side panel for review.
 */

/** Context menu → side panel hand-off (chrome.storage.session). */
export const PENDING_STATUS_KEY = "pendingStatusUpdate";

export interface PendingStatusRead {
  id: string;
  snapshot?: MessageSnapshot;
  error?: string;
}

const UNREADABLE =
  "This page can't be read. Select the message text on a normal web page and try again.";

const isReadableUrl = (url: string | undefined): url is string =>
  !!url && /^https?:\/\//i.test(url) && !/^https:\/\/chromewebstore\.google\.com\//i.test(url);

/** Used by the background worker for the context menu items. */
export const readTabForStatus = async (
  tab: chrome.tabs.Tab,
  info: chrome.contextMenus.OnClickData,
): Promise<PendingStatusRead> => {
  const id = crypto.randomUUID();
  // The menu gives the selection even where scripts can't run (it loses line breaks).
  const fallback: MessageSnapshot | null = info.selectionText?.trim()
    ? {
        url: tab.url || info.pageUrl || "",
        title: tab.title || "",
        text: info.selectionText.trim().slice(0, MESSAGE_TEXT_LIMIT),
        fromSelection: true,
      }
    : null;
  if (!tab.id || !isReadableUrl(tab.url)) {
    return fallback ? { id, snapshot: fallback } : { id, error: UNREADABLE };
  }
  try {
    const [injection] = await chrome.scripting.executeScript({
      // The frame the user clicked in (mail clients may show messages in frames).
      target: { tabId: tab.id, frameIds: [info.frameId ?? 0] },
      func: captureMessageSnapshot,
    });
    const snapshot = injection?.result as MessageSnapshot | undefined;
    if (snapshot?.text) return { id, snapshot };
  } catch {
    // No access to that frame: use the menu's selection, if any.
  }
  return fallback ? { id, snapshot: fallback } : { id, error: UNREADABLE };
};
