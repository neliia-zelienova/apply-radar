import { ApplicationListSkeleton } from "@apply-radar/ui";

/**
 * While the session is checked and the applications load: placeholder rows where
 * the list will be (same padding as ApplicationsView), so opening the extension
 * goes skeleton → list without the login screen or a "Loading…" line in between.
 */
export const LoadingView = () => (
  <div className="relative z-[3] px-3 pb-4 pt-4">
    <ApplicationListSkeleton />
  </div>
);
