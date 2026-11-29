import { useState } from "react";
import {
  APPLICATION_STATUSES,
  type ApplicationSortField,
  type ApplicationStatus,
} from "@apply-radar/shared";
import {
  ApplicationList,
  ApplicationsToolbar,
  SortMenu,
  type useApplicationsStore,
} from "@apply-radar/ui";

type Store = ReturnType<typeof useApplicationsStore>;

/**
 * The applications in the popup: the same toolbar (search, status chips,
 * sort) and list rows as the web dashboard.
 */
export const ApplicationsView = ({
  store,
  search,
  onSearch,
  sortBy,
  sortOrder,
  onSort,
}: {
  store: Store;
  search: string;
  onSearch: (value: string) => void;
  sortBy: ApplicationSortField;
  sortOrder: "asc" | "desc";
  onSort: (sortBy: ApplicationSortField, sortOrder: "asc" | "desc") => void;
}) => {
  const [hidden, setHidden] = useState<ReadonlySet<ApplicationStatus>>(new Set());
  const [showArchived, setShowArchived] = useState(false);

  const toggleStatus = (status: ApplicationStatus) =>
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(status)) next.delete(status);
      else next.add(status);
      return next;
    });

  // store.applications is already searched and sorted.
  const needle = search.trim().toLowerCase();
  const matching = store.allApplications.filter(
    (a) => !a.archived && (!needle || a.name.toLowerCase().includes(needle)),
  );
  const counts = Object.fromEntries(APPLICATION_STATUSES.map((s) => [s, 0])) as Record<
    ApplicationStatus,
    number
  >;
  for (const app of matching) counts[app.status] += 1;
  const archivedCount = store.allApplications.filter((a) => a.archived).length;
  const listed = store.applications.filter(
    (a) => !hidden.has(a.status) && (showArchived || !a.archived),
  );
  const emptyMessage =
    store.allApplications.length === 0
      ? { title: "No applications yet", hint: "Add one with the buttons above." }
      : needle
        ? { title: `No results for “${search.trim()}”`, hint: "Try another company name." }
        : // Only archived ones left, and they're hidden: no status chip would help.
          !showArchived && store.allApplications.every((a) => a.archived)
          ? { title: "Everything is archived", hint: "Show archived applications with the Archived chip above." }
          : { title: "Nothing to show", hint: "Every status is switched off above." };

  if (store.isLoading && store.allApplications.length === 0) {
    return (
      <div className="py-16 text-center text-sm text-gray-400 dark:text-slate-500">
        Loading your applications…
      </div>
    );
  }

  return (
    <main data-radar-avoid className="relative z-[3] flex flex-col gap-4 px-3 pb-4 pt-1">
      <ApplicationsToolbar
        search={search}
        onSearch={onSearch}
        counts={counts}
        hidden={hidden}
        onToggleStatus={toggleStatus}
        archived={{
          count: archivedCount,
          shown: showArchived,
          onToggle: () => setShowArchived((v) => !v),
        }}
      >
        <SortMenu sortBy={sortBy} sortOrder={sortOrder} onChange={onSort} />
      </ApplicationsToolbar>
      <ApplicationList
        applications={listed}
        onUpdate={store.updateApplication}
        onArchive={(id, archived) =>
          void store.updateApplication(id, (app) => ({ ...app, archived }))
        }
        onDelete={(id) => void store.deleteApplication(id)}
        emptyMessage={emptyMessage}
      />
    </main>
  );
};
