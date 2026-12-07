import { useCallback, useEffect, useRef, useState } from "react";
import type { JobSearch, JobSearchOutcome } from "@apply-radar/shared";
import { api } from "../api";

/**
 * The signed-in user's job searches (newest first). `current` is the open one;
 * the API creates it on first use, so it's there once loaded.
 */
export const useJobSearches = () => {
  const [searches, setSearches] = useState<JobSearch[]>([]);
  const [error, setError] = useState<string | null>(null);
  // Only the newest request may write the list.
  const requestId = useRef(0);

  const reload = useCallback(async () => {
    const id = ++requestId.current;
    try {
      const list = await api.jobSearches.list();
      if (id === requestId.current) {
        setSearches(list);
        setError(null);
      }
    } catch (e) {
      if (id === requestId.current) {
        setError(e instanceof Error ? e.message : "Couldn't load your job searches.");
      }
    }
  }, []);

  useEffect(() => {
    void reload();
    // Back to this tab: a search may have been started in another tab or device.
    const onFocus = () => {
      if (document.visibilityState === "visible") void reload();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [reload]);

  /** Ends the current search and starts a new one; resolves with the new search. */
  const start = useCallback(
    async (input: { name?: string; outcome?: JobSearchOutcome }) => {
      const started = await api.jobSearches.start(input);
      await reload();
      return started;
    },
    [reload],
  );

  const current = searches.find((s) => s.endedAt === null) ?? null;
  const past = searches.filter((s) => s.endedAt !== null);
  return { searches, current, past, error, reload, start };
};
