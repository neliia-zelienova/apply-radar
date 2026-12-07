import { useEffect, useState } from "react";
import type { JobSearch } from "@apply-radar/shared";
import { api } from "../services/app-radar-api";

/**
 * The signed-in user's current job search, for the line above the list
 * (managing searches is on the web dashboard). Loaded with the applications,
 * i.e. when the panel opens or the account changes. Null while loading, when
 * signed out or on this device only, and when the request fails: the line is
 * just left out then.
 */
export const useCurrentJobSearch = (userId: string | null): JobSearch | null => {
  // Keyed by account, so another account's search never shows for a moment.
  const [loaded, setLoaded] = useState<{ userId: string; search: JobSearch | null } | null>(
    null,
  );

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    api.jobSearches
      .list()
      .then((searches) => {
        if (!cancelled) {
          setLoaded({ userId, search: searches.find((s) => s.endedAt === null) ?? null });
        }
      })
      .catch(() => {
        // Not worth a banner: the list itself still works.
      });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  return userId && loaded?.userId === userId ? loaded.search : null;
};
