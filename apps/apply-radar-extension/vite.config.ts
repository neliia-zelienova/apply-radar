import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from '@tailwindcss/vite';

/** Content script that marks the web app's pages (src/content/web-app-marker.ts). */
const WEB_APP_MARKER = "web_app_marker.js";

/** Match pattern for a URL's origin; match patterns cover every port. */
const originPattern = (url: string) => {
  const { protocol, hostname } = new URL(url);
  return `${protocol}//${hostname}/*`;
};


/**
 * Adds the web app marker to dist/manifest.json, matching the web app's host
 * (VITE_WEB_APP_URL, any port), so the web app can tell the extension is
 * installed. The host also goes into host_permissions, so the background can
 * mark tabs that were already open when the extension got installed.
 */
const webAppMarkerManifest = (webAppUrl: string, apiUrl?: string): Plugin => {
  let outDir = "dist";
  return {
    name: "apply-radar:web-app-marker-manifest",
    apply: "build",
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const webAppMatch = originPattern(webAppUrl);
      // The API host (cookies + requests) and the web app host (marker script).
      // Nothing else is hard-coded in manifest.json, so a production build has
      // no localhost permissions and a local build only localhost.
      const hosts = [webAppMatch, ...(apiUrl ? [originPattern(apiUrl)] : [])];
      const file = resolve(outDir, "manifest.json");
      const manifest = JSON.parse(readFileSync(file, "utf8"));
      manifest.content_scripts = [
        { matches: [webAppMatch], js: [WEB_APP_MARKER], run_at: "document_start" },
      ];
      manifest.host_permissions = [...new Set([...(manifest.host_permissions ?? []), ...hosts])];
      writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`);
    },
  };
};

/**
 * The store build must point at production. Without this check a missing
 * VITE_WEB_APP_URL silently falls back to localhost: the uploaded extension
 * would open localhost as the dashboard and ask for a localhost permission.
 */
const assertStoreUrls = (urls: Record<string, string | undefined>) => {
  const problems = Object.entries(urls).flatMap(([name, value]) => {
    if (!value) return [`${name} is not set`];
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      return [`${name} is not a URL: ${value}`];
    }
    if (url.protocol !== "https:") return [`${name} must use https: ${value}`];
    if (["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
      return [`${name} points to localhost: ${value}`];
    }
    return [];
  });
  if (problems.length > 0) {
    throw new Error(
      [
        "Store build stopped, the extension would not work for users:",
        ...problems.map((p) => `  - ${p}`),
        "Set both in apps/apply-radar-extension/.env.store (check the spelling, and that the",
        "file has no invisible character at the start), or pass them on the command line, e.g.",
        "  VITE_API_URL=https://<site>.web.app/api VITE_WEB_APP_URL=https://<site>.web.app pnpm --filter apply-radar-extension build:store",
      ].join("\n"),
    );
  }
};

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd());
  if (mode === "store") {
    assertStoreUrls({
      VITE_API_URL: env.VITE_API_URL?.trim(),
      VITE_WEB_APP_URL: env.VITE_WEB_APP_URL?.trim(),
    });
  }
  const webAppUrl = env.VITE_WEB_APP_URL?.trim() || "http://localhost:5173";
  const apiUrl = env.VITE_API_URL?.trim();
  return {
    build: {
      rollupOptions: {
        input: {
          side_panel: "index.html",
          background: "src/background/index.ts",
          web_app_marker: "src/content/web-app-marker.ts",
        },
        output: {
          entryFileNames: "[name].js",
        },
      },
      outDir: "dist",
    },
    plugins: [react(), tailwindcss(), webAppMarkerManifest(webAppUrl, apiUrl)],
    resolve: {
      // @apply-radar/ui has React as a peer dependency; make sure only one copy is bundled.
      dedupe: ["react", "react-dom"],
    },
  };
});
