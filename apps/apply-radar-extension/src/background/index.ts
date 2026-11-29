import { PENDING_IMPORT_KEY, readTabForImport } from "../services/page-import";
import { isWebAppUrl, WEB_APP_MATCH } from "../services/web-app";
import { PENDING_STATUS_KEY, readTabForStatus } from "../services/status-from-page";

const ADD_FROM_PAGE_MENU_ID = "apply-radar-add-from-page";
const STATUS_FROM_SELECTION_MENU_ID = "apply-radar-status-from-selection";
const STATUS_FROM_PAGE_MENU_ID = "apply-radar-status-from-page";
const MENU_IDS = [ADD_FROM_PAGE_MENU_ID, STATUS_FROM_SELECTION_MENU_ID, STATUS_FROM_PAGE_MENU_ID];

chrome.runtime.onInstalled.addListener(() => {
  console.log("Background Service Worker working...");
  // Right-click on any page: "Add this job to Apply Radar", and "Update
  // application status" from the selected text or the open email/page.
  // (Re)created on install/update; removeAll first, since creating an existing id fails.
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: ADD_FROM_PAGE_MENU_ID,
      title: "Add this job to Apply Radar",
      contexts: ["page"],
    });
    chrome.contextMenus.create({
      id: STATUS_FROM_SELECTION_MENU_ID,
      title: "Update application status from selected text",
      contexts: ["selection"],
    });
    chrome.contextMenus.create({
      id: STATUS_FROM_PAGE_MENU_ID,
      title: "Update application status from this page",
      contexts: ["page"],
    });
  });
  // Web app tabs that were open before the install get the marker content
  // script only when they reload: mark them now, so their "Get extension"
  // button goes away right after installing.
  if (WEB_APP_MATCH) {
    chrome.tabs.query({ url: WEB_APP_MATCH }, (tabs) => {
      if (chrome.runtime.lastError) return;
      for (const tab of tabs) {
        if (tab.id === undefined) continue;
        chrome.scripting
          .executeScript({ target: { tabId: tab.id }, files: ["web_app_marker.js"] })
          .catch(() => {}); // e.g. an error page in that tab
      }
    });
  }
  // Interview reminders were removed: drop their leftover metadata.
  chrome.storage.local.get(null, (items) => {
    const stale = Object.keys(items ?? {}).filter((key) => key.startsWith("interview-"));
    if (stale.length > 0) chrome.storage.local.remove(stale);
  });
});

chrome.commands.onCommand.addListener((command: string) => {
  if (command === "open_side_panel") {
    chrome.windows.getCurrent((w: chrome.windows.Window) => {
      const windowId = w?.id;
      if (typeof windowId === "number") {
        chrome.sidePanel.open({ windowId });
      }
      console.log("Command/Ctrl + O triggered! :)");
    });
  }
});

// Context menu: open the side panel (only allowed right in the click handler),
// read the page (the click grants activeTab for it) and hand it to the panel,
// which opens the pre-filled "Add application" form, or the status review card.
// Hide the menu items on the web dashboard (nothing to read there). Chrome
// can't exclude URLs from a menu item, so its visibility follows the active tab.
const updateMenuFor = (url: string | undefined) => {
  for (const id of MENU_IDS) {
    chrome.contextMenus.update(id, { visible: !isWebAppUrl(url) }, () => {
      void chrome.runtime.lastError; // not created yet (first install): ignore
    });
  }
};
chrome.tabs.onActivated.addListener(({ tabId }) => {
  chrome.tabs.get(tabId, (tab) => {
    if (!chrome.runtime.lastError) updateMenuFor(tab?.url);
  });
});
chrome.tabs.onUpdated.addListener((_tabId, change, tab) => {
  if (change.url && tab.active) updateMenuFor(tab.url);
});
chrome.windows.onFocusChanged.addListener((windowId) => {
  if (windowId === chrome.windows.WINDOW_ID_NONE) return;
  chrome.tabs.query({ active: true, windowId }, ([tab]) => updateMenuFor(tab?.url));
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!tab || !MENU_IDS.includes(String(info.menuItemId))) return;
  if (isWebAppUrl(tab.url)) return; // menu shown before its visibility caught up
  if (typeof tab.windowId === "number") {
    chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {
      // Panel can't open (e.g. another one is focused); the page still waits for it.
    });
  }
  if (info.menuItemId === ADD_FROM_PAGE_MENU_ID) {
    void readTabForImport(tab).then((pending) =>
      chrome.storage.session.set({ [PENDING_IMPORT_KEY]: pending }),
    );
  } else {
    void readTabForStatus(tab, info).then((pending) =>
      chrome.storage.session.set({ [PENDING_STATUS_KEY]: pending }),
    );
  }
});
