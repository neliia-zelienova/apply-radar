import { useCallback, useMemo, useRef, useState } from "react";
import {
  createRemoteRepository,
  type ApplicationSortField,
} from "@apply-radar/shared";
import {
  ApplicationsContext,
  BannerAction,
  RadarBackground,
  RadarEffectsContext,
  StatusBanner,
  ThemeContext,
  useApplicationsStore,
} from "@apply-radar/ui";
import LoginPage from "./components/login/LoginPage";
import { LoadingView } from "./components/loading-view";
import "./App.css";
import { ApplicationsView } from "./components/applications-view";
import { Header } from "./components/header/header";
import { AuthContext } from "./context/auth-context";
import { CsvContext } from "./context/csv-context";
import { CsvTools, type CsvToolsHandle } from "./components/csv/csv-tools";
import { useCsvImportHandoff } from "./hooks/use-csv-import-handoff";
import { useAuth } from "./hooks/use-auth";
import { useTheme } from "./hooks/use-theme";
import { useAccountUpload } from "./hooks/use-account-upload";
import { useRadarEffectsPreference } from "./hooks/use-radar-effects-preference";
import { api } from "./services/app-radar-api";
import { localRepository } from "./utils/local-repository";

function App() {
  const [search, setSearch] = useState("");
  const [filterStatus, setFilterStatus] = useState("All");
  const [sortBy, setSortBy] = useState<ApplicationSortField>("date");
  // Newest first, as on the web dashboard.
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");

  const { theme, toggleTheme } = useTheme();
  const radarEffects = useRadarEffectsPreference();
  const auth = useAuth();

  // Signed in with Google: the account (API) is the source of truth.
  // "Device only": applications stay in chrome.storage.
  const repository = useMemo(
    () =>
      auth.authType === "google" && auth.userId
        ? createRemoteRepository(api)
        : auth.authType === "local"
          ? localRepository
          : null,
    // userId: switching accounts (e.g. in the web app) reloads that account's data.
    [auth.authType, auth.userId],
  );

  const store = useApplicationsStore({
    repository,
    search,
    filterStatus,
    sortBy,
    sortOrder,
  });

  const upload = useAccountUpload({
    enabled: auth.authType === "google",
    userId: auth.userId,
    onUploaded: store.reload,
  });

  const csvRef = useRef<CsvToolsHandle>(null);
  const importCsv = useCsvImportHandoff({
    ready: !!repository,
    pickFile: useCallback(() => csvRef.current?.pickFile(), []),
    askForFile: useCallback(() => csvRef.current?.askForFile(), []),
  });
  const csvContext = useMemo(
    () => (repository ? { importCsv, exportCsv: () => csvRef.current?.exportFile() } : null),
    [repository, importCsv],
  );

  const applicationsContext = {
    applications: store.applications,
    total: store.total,
    search,
    setSearch,
    setFilterStatus,
    createApplication: store.createApplication,
    deleteApplication: store.deleteApplication,
    archiveApplication: store.archiveApplication,
    updateApplication: store.updateApplication,
    sortBy,
    sortOrder,
    setSortBy,
    setSortOrder,
  };

  const uploadBanner = (() => {
    const { state } = upload;
    switch (state.status) {
      case "uploading":
        return (
          <StatusBanner>
            Copying applications from this device to your account… {state.done}{" "}
            of {state.total}
          </StatusBanner>
        );
      case "done":
        return (
          <StatusBanner
            tone="success"
            actions={<BannerAction onClick={upload.dismiss}>Dismiss</BannerAction>}
          >
            Copied {state.uploaded} application{state.uploaded === 1 ? "" : "s"}{" "}
            from this device to your account.
          </StatusBanner>
        );
      case "partial":
        return (
          <StatusBanner
            tone="error"
            actions={
              <>
                <BannerAction onClick={() => void upload.retry()}>Retry</BannerAction>
                <BannerAction onClick={upload.dismiss}>Dismiss</BannerAction>
              </>
            }
          >
            Copied {state.uploaded} of {state.uploaded + state.failed.length}.
            Not copied:{" "}
            {state.failed.map((f) => `${f.name} (${f.error})`).join("; ")}
          </StatusBanner>
        );
      default:
        return null;
    }
  })();

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme }}>
      <RadarEffectsContext.Provider value={radarEffects}>
        <AuthContext.Provider value={auth}>
          <ApplicationsContext.Provider value={applicationsContext}>
          <CsvContext.Provider value={csvContext}>
            {repository && (
              <CsvTools
                ref={csvRef}
                list={() => repository.list()}
                // Signed in: every job search, so a job from an earlier search is found too.
                existing={() => (auth.authType === "google" ? api.applications.list("all") : repository.list())}
                create={(app) => repository.create(app)}
                // Device storage rewrites the whole list on each save: one at a time.
                parallel={auth.authType === "google" ? 4 : 1}
                onImported={() => void store.reload()}
              />
            )}
            {/* Faint radar net behind the popup (no "detections" here: the list fills it). */}
            {radarEffects.enabled && <RadarBackground />}
            <div className="relative z-[1]">
              <Header />
              {auth.authType ? (
                <>
                  {(uploadBanner || store.error) && (
                    <div className="relative z-10 -mt-3 flex flex-col gap-2 px-3">
                      {uploadBanner}
                      {store.error && (
                        <StatusBanner
                          tone="error"
                          actions={
                            <>
                              <BannerAction onClick={() => void store.reload()}>
                                Reload
                              </BannerAction>
                              <BannerAction onClick={store.clearError}>
                                Dismiss
                              </BannerAction>
                            </>
                          }
                        >
                          {store.error}
                        </StatusBanner>
                      )}
                    </div>
                  )}
                  <ApplicationsView
                    store={store}
                    search={search}
                    onSearch={setSearch}
                    sortBy={sortBy}
                    sortOrder={sortOrder}
                    onSort={(by, order) => {
                      setSortBy(by);
                      setSortOrder(order);
                    }}
                  />
                </>
              ) : auth.checked ? (
                <LoginPage />
              ) : (
                <LoadingView />
              )}
            </div>
          </CsvContext.Provider>
          </ApplicationsContext.Provider>
        </AuthContext.Provider>
      </RadarEffectsContext.Provider>
    </ThemeContext.Provider>
  );
}

export default App;
