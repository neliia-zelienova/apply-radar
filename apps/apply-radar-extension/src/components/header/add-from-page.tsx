import { Loader2, ScanText } from "lucide-react";
import {
  ApplicationForm,
  BannerAction,
  StatusBanner,
  useApplicationContext,
} from "@apply-radar/ui";
import { useAuthContext } from "../../context/auth-context";
import { useIsOnWebApp } from "../../hooks/use-is-on-web-app";
import { usePageImport } from "../../hooks/use-page-import";
import { PillButton } from "./pill-button";

/**
 * "From this page" button: reads the job posting in the current tab and opens
 * the "Add application" form pre-filled. The context menu item ("Add this job
 * to Apply Radar") ends up here too.
 */
export const AddFromPageButton = () => {
  const { authType } = useAuthContext();
  const { createApplication } = useApplicationContext();
  const { state, importFromActiveTab, reset } = usePageImport({ authType });
  const busy = state.status === "reading";
  // Nothing to import from the dashboard itself (it has its own "Add by link").
  // The button stays, disabled: hiding it while that tab is active made it
  // look like the extension had no way to add from a page.
  const onWebApp = useIsOnWebApp();

  return (
    <>
      <PillButton
        onClick={() => void importFromActiveTab()}
        disabled={busy || onWebApp}
        aria-busy={busy}
        aria-label="Add application from this page"
        title={
          onWebApp
            ? "Open a job posting in this tab, then add it from here"
            : "Read the job posting in the current tab"
        }
      >
        {busy ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <ScanText className="h-3.5 w-3.5" />
        )}
        {busy ? "Reading page…" : "From this page"}
      </PillButton>

      {state.status === "error" && (
        <StatusBanner
          tone="error"
          // The header follows the theme, so the banner's own colors fit.
          className="basis-full"
          actions={<BannerAction onClick={reset}>Dismiss</BannerAction>}
        >
          {state.message}
        </StatusBanner>
      )}

      {state.status === "ready" && (
        <ApplicationForm
          // A new form per import, so it starts from this page's values.
          key={state.id}
          externalOpen
          draft={state.draft}
          notice={
            authType === "local" ? (
              <>
                {state.notice}
                <span className="mt-1.5 block text-xs opacity-80">
                  Want AI to fill this in and add a short summary? Log in with Google from
                  the account menu (top right). Applications already saved on this device
                  are copied to your account.
                </span>
              </>
            ) : (
              state.notice
            )
          }
          onSave={async (application) => {
            const saved = await createApplication(application);
            if (saved) reset();
            return saved;
          }}
          onCancel={reset}
        />
      )}
    </>
  );
};
