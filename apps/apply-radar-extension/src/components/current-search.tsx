import { ExternalLink } from "lucide-react";
import { searchPeriod, type JobSearch } from "@apply-radar/shared";
import { openWebApp } from "../services/web-app";

/**
 * Above the list: which job search it shows (the current one, like the web
 * dashboard's default), and a link to manage searches on the dashboard.
 */
export const CurrentSearch = ({ search }: { search: JobSearch }) => (
  <div className="-mt-1 flex items-center justify-between gap-3 px-1 text-xs text-gray-500 dark:text-slate-400">
    <span
      className="min-w-0 truncate text-left"
      // With a name, the period goes in the tooltip.
      title={search.name ? searchPeriod(search) : undefined}
    >
      Current search:{" "}
      <span className="font-medium text-gray-700 dark:text-slate-200">
        {search.name || searchPeriod(search)}
      </span>
    </span>
    <button
      type="button"
      onClick={() => void openWebApp()}
      title="Start a new search or look at past ones on the web dashboard"
      className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-sm font-medium text-teal-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/50 dark:text-teal-300"
    >
      Manage searches
      <ExternalLink className="h-3 w-3" aria-hidden />
    </button>
  </div>
);
