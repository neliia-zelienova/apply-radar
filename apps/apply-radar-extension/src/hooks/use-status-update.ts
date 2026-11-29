import { useCallback, useEffect, useRef, useState } from "react";
import {
  readStatusUpdate,
  type Application,
  type MessageSnapshot,
  type StatusUpdateRead,
} from "@apply-radar/shared";
import { api } from "../services/app-radar-api";
import { PENDING_STATUS_KEY, type PendingStatusRead } from "../services/status-from-page";

export type StatusUpdateState =
  | { status: "idle" }
  | { status: "reading" }
  | { status: "ready"; id: string; read: StatusUpdateRead; snapshot: MessageSnapshot }
  | { status: "error"; message: string };

/**
 * "Update application status from selected text / this page" (context menu):
 * reads what the message says and which application it's about, for the
 * review card. Nothing is saved here.
 *
 * Signed in with Google, the API's AI (when configured) reads it, including
 * interview dates; otherwise wording rules on the device do.
 */
export const useStatusUpdate = ({
  authType,
  applications,
  ready,
  blocked,
}: {
  authType: "google" | "local" | null;
  /** All the user's applications, archived ones too. */
  applications: readonly Application[];
  /** The applications have loaded (matching needs them). */
  ready: boolean;
  /** Another flow's form is open: wait until it closes. */
  blocked: boolean;
}) => {
  const [state, setState] = useState<StatusUpdateState>({ status: "idle" });
  // Read with the list as it is then, without re-running the storage listener.
  const applicationsRef = useRef(applications);
  applicationsRef.current = applications;

  const read = useCallback(
    async (snapshot: MessageSnapshot) => {
      setState({ status: "reading" });
      const detect = authType === "google" ? api.applications.detectStatus : null;
      const result = await readStatusUpdate(snapshot, applicationsRef.current, detect);
      setState({ status: "ready", id: crypto.randomUUID(), read: result, snapshot });
    },
    [authType],
  );

  // While a message is being read or its card is open, a new one waits in storage.
  const busy = state.status === "reading" || state.status === "ready";

  useEffect(() => {
    if (!authType || !ready || busy || blocked) return;
    const take = async () => {
      const stored = await chrome.storage.session.get(PENDING_STATUS_KEY);
      const pending = stored[PENDING_STATUS_KEY] as PendingStatusRead | undefined;
      if (!pending) return;
      await chrome.storage.session.remove(PENDING_STATUS_KEY);
      if (pending.snapshot) await read(pending.snapshot);
      else
        setState({
          status: "error",
          message: pending.error ?? "Couldn't read this page.",
        });
    };
    void take();
    const onChanged = (
      changes: Record<string, chrome.storage.StorageChange>,
      area: string,
    ) => {
      if (area === "session" && changes[PENDING_STATUS_KEY]?.newValue) void take();
    };
    chrome.storage.onChanged.addListener(onChanged);
    return () => chrome.storage.onChanged.removeListener(onChanged);
  }, [authType, ready, busy, blocked, read]);

  return {
    state,
    busy,
    reset: useCallback(() => setState({ status: "idle" }), []),
  };
};
