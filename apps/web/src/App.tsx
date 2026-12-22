import { lazy, Suspense, useEffect, useState } from "react";
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from "react-router";
import { RadarBackground, RadarEffectsContext, ThemeContext } from "@apply-radar/ui";
import { ConfigError } from "./components/config-error";
import { SiteFooter } from "./components/site-footer";
import { SiteHeader } from "./components/site-header";
import { missingConfig } from "./config";
import { useRadarEffectsPreference } from "./hooks/use-radar-effects-preference";
import { useSession } from "./hooks/use-session";
import { useTheme } from "./hooks/use-theme";
import { HomePage } from "./pages/home/home-page";
import { NotFoundPage } from "./pages/not-found-page";
import { SessionContext, useSessionContext, type SessionState } from "./session-context";

// Loaded on demand: visitors of the home page don't download the dashboard
// (or the Markdown renderer).
const DashboardPage = lazy(() =>
  import("./pages/dashboard-page").then((m) => ({ default: m.DashboardPage })),
);
const ContentPage = lazy(() =>
  import("./pages/content-page").then((m) => ({ default: m.ContentPage })),
);

// This browser was signed in last time: lets "/" go to the dashboard before the
// session check answers, instead of flashing the home page first.
const SIGNED_IN_KEY = "apply-radar-signed-in";

const wasSignedIn = () => {
  try {
    return localStorage.getItem(SIGNED_IN_KEY) === "1";
  } catch {
    return false; // storage blocked (private mode etc.)
  }
};

const rememberSignedIn = (status: SessionState["session"]["status"]) => {
  if (status === "loading") return;
  try {
    if (status === "signed-in") localStorage.setItem(SIGNED_IN_KEY, "1");
    else localStorage.removeItem(SIGNED_IN_KEY);
  } catch {
    // storage blocked: "/" just waits for the session check
  }
};

// Only a visit that starts at "/" (address bar, bookmark, a link from elsewhere,
// a reload) can go on to the dashboard. Cleared once the visitor is on another
// page, so the Home link, the logo and Back (e.g. after signing in) show the
// home page.
let visitStartedAtHome = window.location.pathname === "/";

/**
 * "/": signed-in users who open the site here land on the dashboard. Decided
 * once, so signing in elsewhere (the extension) doesn't pull a reader away.
 */
const HomeRoute = () => {
  const { session } = useSessionContext();
  const [toDashboard, setToDashboard] = useState<boolean | null>(() =>
    !visitStartedAtHome ? false : wasSignedIn() ? true : null,
  );
  if (toDashboard === null && session.status !== "loading") {
    setToDashboard(session.status === "signed-in");
  }
  return toDashboard ? <Navigate to="/dashboard" replace /> : <HomePage />;
};

/** Public pages: header with page links, the page, footer. */
const SiteLayout = () => (
  // Clip sideways: demo labels near the scope edge must not widen the page on phones.
  <div className="flex min-h-screen flex-col overflow-x-clip">
    <SiteHeader />
    <Suspense fallback={<div className="flex-1" />}>
      <Outlet />
    </Suspense>
    <SiteFooter />
  </div>
);

const Shell = ({ radarEffects }: { radarEffects: boolean }) => {
  // One session for every page: the header shows "Dashboard" or "Sign in",
  // and only /dashboard waits for it.
  const sessionState = useSession();
  const { pathname } = useLocation();
  const onDashboard =
    pathname === "/dashboard" && sessionState.session.status === "signed-in";

  useEffect(() => {
    window.scrollTo(0, 0);
    if (pathname !== "/") visitStartedAtHome = false;
  }, [pathname]);

  const { status } = sessionState.session;
  useEffect(() => rememberSignedIn(status), [status]);

  return (
    <SessionContext.Provider value={sessionState}>
      {/* Net + sweep everywhere; the "detections" easter egg only on the dashboard. */}
      {radarEffects && <RadarBackground detections={onDashboard} labels={false} />}
      <div className="relative z-[1]">
        <Routes>
          <Route
            path="/dashboard"
            element={
              <Suspense fallback={null}>
                <DashboardPage />
              </Suspense>
            }
          />
          <Route element={<SiteLayout />}>
            <Route index element={<HomeRoute />} />
            <Route
              path="about"
              element={<ContentPage key="about" slug="about" fallbackTitle="About" />}
            />
            <Route
              path="extension"
              element={<ContentPage key="extension" slug="extension" fallbackTitle="Extension" />}
            />
            <Route
              path="ai-agents"
              element={
                <ContentPage key="ai-agents" slug="ai-agents" fallbackTitle="AI agents" />
              }
            />
            <Route
              path="privacy"
              element={<ContentPage key="privacy" slug="privacy" fallbackTitle="Privacy Policy" />}
            />
            <Route
              path="terms"
              element={<ContentPage key="terms" slug="terms" fallbackTitle="Terms of Service" />}
            />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </div>
    </SessionContext.Provider>
  );
};

export default function App() {
  const theme = useTheme();
  const radarEffects = useRadarEffectsPreference();

  return (
    <ThemeContext.Provider value={theme}>
      <RadarEffectsContext.Provider value={radarEffects}>
        {missingConfig.length > 0 ? (
          <ConfigError missing={missingConfig} />
        ) : (
          <BrowserRouter>
            <Shell radarEffects={radarEffects.enabled} />
          </BrowserRouter>
        )}
      </RadarEffectsContext.Provider>
    </ThemeContext.Provider>
  );
}
