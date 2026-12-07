import { useCallback, useSyncExternalStore } from "react";

/** Tailwind's `max-sm`: narrower than the `sm` breakpoint (40rem). */
export const PHONE_QUERY = "(width < 40rem)";

/** Whether `query` matches, kept up to date (e.g. on resize or rotation). */
export const useMediaQuery = (query: string): boolean => {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", onChange);
      return () => list.removeEventListener("change", onChange);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches);
};
