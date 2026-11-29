import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { type Application } from "@apply-radar/shared";
import { AppHeader, ApplicationForm, useApplicationContext } from "@apply-radar/ui";
import { useAuthContext } from "../../context/auth-context";
import { SettingsDropdown } from "./settings-dropdown";
import { OpenWebAppButton } from "./open-web-app-button";
import { AddFromPageButton } from "./add-from-page";
import { PillButton } from "./pill-button";
import { usePageImport } from "../../hooks/use-page-import";
import { useStatusUpdate } from "../../hooks/use-status-update";
import { StatusUpdateFlow } from "../status-update/status-update-flow";

export const Header = () => {
  const { createApplication, allApplications = [], isLoading = false } = useApplicationContext();
  const { authType } = useAuthContext();
  // Context-menu pages: one form at a time. While one flow's form is open, the
  // other's page waits in storage (a new form would replace unsaved edits).
  const [importBusy, setImportBusy] = useState(false);
  const statusUpdate = useStatusUpdate({
    authType,
    applications: allApplications,
    ready: !isLoading,
    blocked: importBusy,
  });
  const pageImport = usePageImport({ authType, blocked: statusUpdate.busy });
  useEffect(() => setImportBusy(pageImport.busy), [pageImport.busy]);

  // Resolves false on failure, which keeps the form open with the draft.
  const createNewApp = (application: Application) => createApplication(application);

  return (
    <AppHeader
      right={
        <div className="flex items-center gap-2">
          {/* The web dashboard needs an account, so only for Google sign-in. */}
          {authType === "google" && <OpenWebAppButton />}
          <SettingsDropdown />
        </div>
      }
    >
      {authType !== null && (
        <div className="flex flex-wrap items-center gap-2">
          <ApplicationForm
            triggerComponent={
              <PillButton>
                <Plus className="h-3.5 w-3.5" />
                Add application
              </PillButton>
            }
            onSave={createNewApp}
          />
          <AddFromPageButton pageImport={pageImport} />
          <StatusUpdateFlow statusUpdate={statusUpdate} />
        </div>
      )}
    </AppHeader>
  );
};
