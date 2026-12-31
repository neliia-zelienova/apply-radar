import { useCallback, useEffect, useRef } from "react";

/** Popup → side panel: "import a CSV file" (chrome.storage.session, time it was asked). */
export const PENDING_CSV_IMPORT_KEY = "pendingCsvImport";
/** An older request is a leftover (e.g. the panel never opened): ignored. */
const MAX_AGE_MS = 60_000;

const isPanel = () => document.documentElement.dataset.view === "panel";

/**
 * A file dialog can close the toolbar popup (depending on the OS), which loses
 * the import. So Import in the popup opens the side panel instead, which asks
 * for the file there. In the side panel, it picks the file right away.
 */
export const useCsvImportHandoff = ({
  ready,
  pickFile,
  askForFile,
}: {
  /** The panel can import (signed in or device only). */
  ready: boolean;
  /** Opens the file dialog (needs a click on this page). */
  pickFile: () => void;
  /** Shows "Choose a file" in the panel, for a request from the popup. */
  askForFile: () => void;
}) => {
  // Known before the click: sidePanel.open must be called right in the click.
  const windowId = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (isPanel()) return;
    chrome.windows.getCurrent((w) => {
      windowId.current = w?.id;
    });
  }, []);

  // Side panel: take a request from the popup (now, or when it arrives).
  useEffect(() => {
    if (!ready || !isPanel()) return;
    const take = async () => {
      const stored = await chrome.storage.session.get(PENDING_CSV_IMPORT_KEY);
      const askedAt = stored[PENDING_CSV_IMPORT_KEY] as number | undefined;
      if (askedAt === undefined) return;
      await chrome.storage.session.remove(PENDING_CSV_IMPORT_KEY);
      if (Date.now() - askedAt < MAX_AGE_MS) askForFile();
    };
    void take();
    const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === "session" && changes[PENDING_CSV_IMPORT_KEY]?.newValue) void take();
    };
    chrome.storage.onChanged.addListener(onChanged);
    return () => chrome.storage.onChanged.removeListener(onChanged);
  }, [ready, askForFile]);

  return useCallback(() => {
    if (isPanel() || windowId.current === undefined || !chrome.sidePanel?.open) {
      pickFile();
      return;
    }
    const opening = chrome.sidePanel.open({ windowId: windowId.current });
    const asking = chrome.storage.session.set({ [PENDING_CSV_IMPORT_KEY]: Date.now() });
    Promise.all([opening, asking]).then(
      () => window.close(),
      () => {
        // No side panel here: pick the file in the popup after all.
        void chrome.storage.session.remove(PENDING_CSV_IMPORT_KEY);
        pickFile();
      },
    );
  }, [pickFile]);
};
