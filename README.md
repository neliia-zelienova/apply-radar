# Blipfer

**From blip to offer. Every application on your radar.**

_Formerly Apply Radar._ Blipfer keeps all your job applications on one screen, so you always know what's waiting for a
reply, which interviews are coming up and what you can let go. It's a free Chrome extension and a web
dashboard at [blipfer.web.app](https://blipfer.web.app).

- **Add jobs in one click:** "From this page" (or right-click → **Add this job to Blipfer**) fills in
  company, position and location from the job posting you're viewing. Signed-in users also get AI
  suggestions and a one-line summary.
- **Follow every application:** statuses (Applied, Interview, Offer, Rejected), reminders when there's
  no reply, interviews with dates, links and notes, favourites, search and an archive.
- **Your data, your choice:** keep everything on your device, or sign in with Google to use the same
  applications in the extension and the web dashboard.
- No ads, no analytics. [Privacy policy](https://blipfer.web.app/privacy) ·
  [Terms](https://blipfer.web.app/terms)

This repository is the monorepo for all of it: the API, the extension, the web app and their shared
packages (see [Apps](#apps) and [Shared code](#shared-code)).

## Package manager

This repo uses **pnpm workspaces**.

### Install

From the repo root:

```bash
pnpm install
```

### Common scripts

Run from the repo root:

```bash
# build everything
pnpm -r build

# lint everything
pnpm -r lint

# API unit tests (Vitest; add --coverage via `pnpm --filter api test:cov`)
pnpm --filter api test

# API e2e tests: the real app against a throwaway local Postgres (localhost
# only; the tests wipe it and refuse any other host, so never Neon)
docker run -d --name apply-radar-e2e-pg -p 54329:5432 \
  -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=apply_radar_e2e postgres:16-alpine
E2E_DATABASE_URL=postgresql://postgres:postgres@localhost:54329/apply_radar_e2e pnpm test:e2e

# start API in watch mode
pnpm dev:api

# start extension dev server
pnpm dev:ext

# start the web dashboard (http://localhost:5173)
pnpm dev:web
```

## Apps

| App | What it is |
| --- | --- |
| `apps/api` | NestJS + Prisma (PostgreSQL/Neon). Google sign-in, JWT access token + HttpOnly refresh cookie. Every route is under `/api` (e.g. `http://localhost:3010/api/application`). All `/api/application`, `/api/interview`, `/api/users` routes require `Authorization: Bearer <token>`; `GET /api/pages/:slug` (public page text) doesn't. |
| `apps/apply-radar-extension` | Chrome extension. **Signed in with Google**: reads/writes the account via the API (applications saved "device only" are copied to the account once, on first sign-in). **Device only**: data stays in `chrome.storage`. |
| `apps/web` | Public pages (`/` home, `/about`, `/extension`, `/privacy`, `/terms`) and the dashboard at `/dashboard` for signed-in users — the same applications as the extension, in a wider layout: an overview with a small radar (stage by distance from the center, time since applying clockwise; click a blip to open it in the list) and the stats, above the list. |

### Web dashboard setup

1. `cp apps/web/.env.example apps/web/.env` and fill in `VITE_API_URL` (the API including its `/api` prefix, e.g. `http://localhost:3010/api`)
   and `VITE_GOOGLE_OAUTH_CLIENT_ID` (the same **Web application** OAuth client as the extension).
2. In Google Cloud Console → that OAuth client → **Authorized redirect URIs**, add
   `http://localhost:5173/oauth2` (the web sign-in popup returns there).
3. The API must allow the web origin (CORS). Without `CORS_ORIGINS` set, local dev already allows
   `http://localhost:5173`; if you set `CORS_ORIGINS`, include it there.
4. `pnpm dev:api` and `pnpm dev:web`, then open http://localhost:5173 (the home page; the dashboard is at `/dashboard`).
   When signed in with Google, the extension header has a dashboard button that opens (or focuses) it;
   set `VITE_WEB_APP_URL` in the extension env if the web app runs elsewhere (default `http://localhost:5173`).

The web app keeps the access token in memory and restores the session from the refresh cookie on reload.
That cookie is shared with the extension in the same browser, so signing in, signing out or switching
accounts in one app is picked up by the other (on open/focus and every 30s). "Device only" mode in the
extension is never switched automatically.

### Hosting

The web app is on **Firebase Hosting**, configured in `apps/web/firebase.json`: `blipfer.web.app` is
the main site, and `apply-radar.web.app` (the app's old name) gets the same deploy, so old links and
installed extension versions that call `apply-radar.web.app/api` keep working.
Hosting serves the built web app and forwards every `/api/**` request to the Cloud Run `api` service,
so in production the web app and the API share one origin:

- The refresh cookie is first-party, so browsers that block third-party cookies (Safari, Firefox,
  Chrome incognito) keep you signed in after a reload.
- The web app needs no CORS; `CORS_ORIGINS` only lists the store extension
  (`chrome-extension://<id>`).
- Hosting drops every request cookie except one named `__session`, so production sets
  `REFRESH_COOKIE_NAME=__session` on the API (Terraform, `infra/main.tf`).
- The production web build uses `VITE_API_URL=/api`. The store build of the extension uses
  `VITE_API_URL=https://<site>.web.app/api` and `VITE_WEB_APP_URL=https://<site>.web.app`
  (see "Extension: store build" below).
- Every other path (`/dashboard`, `/about`, `/oauth2`, …) gets `index.html`, because the web app is a
  single-page app. Vite's dev server and `vite preview` do the same locally.
- Requests from Hosting to Cloud Run time out after 60 seconds.

On a push to `main`, CI deploys only what changed: the API when `apps/api`, the `Dockerfile` or the
lockfile changed, and the web app (`firebase deploy --only hosting`) when `apps/web`, `packages/shared`,
`packages/ui` or the lockfile changed. When both changed, the API goes first, and the web app isn't
deployed if the API deploy failed. **Run workflow** (GitHub Actions → CI) on `main` deploys both. To try the Hosting rules locally: `pnpm --filter apply-radar-web build`, then
`npx firebase-tools emulators:start --only hosting` from `apps/web`.

### Editing the public pages

The text of `/about`, `/extension`, `/ai-agents`, `/privacy` and `/terms` is Markdown in `apps/web/src/content/`
(one `.md` file per page; titles in `pages.ts`). It's built into the site: edit the file, open a PR,
and it's live with the next web deploy. Raw HTML in the Markdown is shown as text; links starting
with `/` stay in the app. A new page is one `.md` file, one entry in `pages.ts` and a route in
`apps/web/src/App.tsx`. The store links in `/extension`'s Install section (`{{store-links}}`) come
from `VITE_CHROME_WEB_STORE_URL` and `VITE_EDGE_ADDONS_URL`, the same settings as the "Get extension"
button.

`/privacy` and `/terms` are the privacy policy and terms of service the Google OAuth consent screen
and the Chrome Web Store link to (the footer links them on every public page). When you change what
data the app collects or where it's sent, update `/privacy` and its "Last updated" date.

### Add an application from a job page (extension)

"From this page" in the extension header, or right-click → **Add this job to Blipfer** on any page,
opens the "Add application" form pre-filled from the job posting in the current tab. Nothing is saved
until you review it and press Save.

- The page is read in your own browser tab (no request is sent to the job site), so pages behind a login
  or bot protection work too. The toolbar icon and the context menu grant access to that tab only; from the
  side panel the extension asks once per site.
- Company, position, employment type and location come from the page's schema.org `JobPosting` data when
  it has one, otherwise from the title and text.
- If the API has `ANTHROPIC_API_KEY` set (model `claude-haiku-5-5` by default, `ANTHROPIC_MODEL` to change),
  signed-in users also get a one-line summary and better guesses for missing fields. Without a key this step
  is skipped.
- Notes end with the work mode / employment type / location line and "Added from link".

End-to-end check (built extension in Chromium, mocked API, local test pages):
`pnpm --filter apply-radar-extension build && pnpm --filter apply-radar-extension test:e2e`
(first time: `npx playwright install chromium`).

### AI agents (MCP)

Signed-in users can connect an AI agent (Claude Code or any MCP client) at `POST /api/mcp`
(`https://blipfer.web.app/api/mcp` in production). The user creates a personal access token in the
dashboard (account menu → **AI agents**, or the robot button after **Add application** before the first token) and adds the server:

```bash
claude mcp add --transport http --scope user blipfer https://blipfer.web.app/api/mcp \
  --header "Authorization: Bearer blp_…"
```

- **Tokens** (`apps/api/src/api-tokens`): `blp_` + 32 random bytes; only a SHA-256 hash is stored. READ or
  WRITE, up to 10 per user, with an optional expiry (7, 30, 90 or 365 days; 90 by default in the web app),
  revoked by deleting the row, deleted with the user. Only a web session can
  manage them, and they work only on `/api/mcp`.
- **Endpoint** (`apps/api/src/mcp`): the official MCP SDK in stateless mode with plain JSON responses (no
  sessions or streams), so it works through Firebase Hosting and on any Cloud Run instance.
- **Tools:** `list_applications`, `get_application`, `search_summary`, `list_job_searches`, and for WRITE
  tokens `add_application`, `add_application_from_link` (AI page read, 20 per hour per user),
  `update_application`, `add_interview`. No delete tools. They call the same services and DTO validation
  as the REST API.
- **Limits:** 120 requests per minute per user (per API instance).

Try it locally: start the API, create a token in the local dashboard, then
`claude mcp add --transport http blipfer-local http://localhost:3010/api/mcp --header "Authorization: Bearer blp_…"`.

### CSV import and export

Account menu → **Export to CSV** / **Import from CSV** (also "import them from a spreadsheet" in
the empty list). Both run in the browser on top of the REST API: no endpoint of their own.

- **Export:** the search on screen or every search (adds a "Job search" column), archived ones
  included. Columns: Company, Position, Status, Applied (`YYYY-MM-DD`), Link, Summary, Notes,
  Favorite, Archived, Interviews (text, one per line). UTF-8 with a BOM and CRLF, for Excel; cells
  that start with `=` `+` `-` `@` get a `'` so they don't run as formulas.
- **Import:** `,` `;` or tab separated; column names are matched loosely ("Employer", "Job title",
  "Stage", "Date applied", "Job URL"…; see `HEADER_ALIASES` in
  `packages/shared/src/applications/csv.ts`). Every row is shown for review and editing first:
  values Blipfer had to guess or change are amber with the reason, rows it can't send are red.
  Rows already in Blipfer (same link, or same company and position without a link) start
  unticked. Each ticked row is a `POST /application` in the current search, without an id, so a
  re-import never overwrites anything. Interviews aren't imported. Up to 1000 rows per file.
- **Extension** (settings menu → **Import from CSV** / **Export to CSV**, with an account and in
  "Device only" mode): same file format and reading, with a basic preview: rows are ticked or
  unticked, not edited, and rows that can't be saved can't be ticked. Export is what the
  extension shows (the current search, or this device). Each row gets a client UUID when the
  file is read (a retry resends the same one); device-only rows are saved one at a time
  (`chrome.storage` rewrites the whole list). In the toolbar popup, Import opens the side panel
  first, since a file dialog can close the popup. Code:
  `apps/apply-radar-extension/src/components/csv/csv-tools.tsx`.

### Sharing the radar

Dashboard → **Share** (or the job-search menu): a picture of the search on screen, current or past,
to download (1:1, 4:5, 16:9 or the 1.91:1 link preview, light or dark), and a public link to post on
LinkedIn, X or Threads.

- **Drawn on the server** (`apps/api/src/share/`): `share-card.ts` builds an SVG and `resvg` turns it
  into a PNG with the bundled Roboto font (`src/share/fonts`, copied to `dist` by `nest-cli.json`;
  the Docker image has no system fonts). The radar math is a copy of
  `apps/web/src/components/radar/` (`radar-layout.ts`): change both together. The dialog's preview
  and the downloads come from `GET /api/job-search/:id/share/image` (live data, nothing stored).
- **What a link shows** (`share-snapshot.ts`): counts, each blip's status and age, plus a typed
  display name and the offer's company only if the user adds them. No other names, positions,
  links, notes, interviews or ids; the snapshot is stored with the link (`job_search_shares`), so
  a link never changes. Sharing again reuses the newest link unless what the picture is made of
  changed (a fingerprint of the applications' ids, statuses, dates and the options); then it makes a
  new link, and older links keep working. **Stop sharing** sets `revoked_at` on all of the search's links.
- **Public pages:** `/r/<code>` (HTML with `og:` and `twitter:` tags, no scripts) and
  `/r/<code>/image.png` (1200×630, cached 5 minutes in memory and by `Cache-Control`). They're outside
  the `/api` prefix (`app.setup.ts`) because `robots.txt` blocks `/api/` and preview bots obey it;
  Firebase Hosting forwards `/r/**` to Cloud Run. `noindex` comes from a meta tag and
  `X-Robots-Tag`, not `robots.txt`. Rate limited per visitor (`public-rate-limit.guard.ts`).
- **`PUBLIC_WEB_URL`** (e.g. `https://blipfer.web.app`) is where links point: previews need absolute
  URLs, and the API is reached under two hosts. Required in production (sharing answers 503
  without it); locally it defaults to `http://localhost:<PORT>`, where the API serves `/r/` itself.
- **Checking a preview:** after a deploy, paste a link into LinkedIn's
  [Post Inspector](https://www.linkedin.com/post-inspector/); it also refreshes LinkedIn's cache.

### Extension: store build

`public/manifest.json` lists no hosts. The build adds the two it needs to `host_permissions` in
`dist/manifest.json`: the API's host (from `VITE_API_URL`) and the web app's host (from
`VITE_WEB_APP_URL`, which also gets the marker content script). A local build therefore only gets
`http://localhost/*`, and the store build only the production host, so the store review has no
localhost or Google hosts to ask about. Sign-in uses `chrome.identity.launchWebAuthFlow`, which needs no
host permissions.

The store build is the normal build in Vite's `store` mode (`build:store`), which reads the production
URLs from `apps/apply-radar-extension/.env.store`. That file is gitignored, so create it once with:

```
VITE_API_URL=https://<site>.web.app/api
VITE_WEB_APP_URL=https://<site>.web.app
```

Vite loads the regular env file first and `.env.store` on top, so `VITE_GOOGLE_OAUTH_CLIENT_ID` still comes
from your local env (production uses the same Web client). Plain `build` and `local` never read
`.env.store`, so they keep using localhost. In CI there's no file: the same variables are set in the
workflow step's `env:`, which Vite reads as well.

```bash
pnpm --filter apply-radar-extension build:store
jq .host_permissions apps/apply-radar-extension/dist/manifest.json   # ["https://<site>.web.app/*"]
(cd apps/apply-radar-extension/dist && zip -r ../apply-radar-extension.zip .)
```

- Raise `version` in `public/manifest.json` for every upload; the store rejects a version it has seen.
- The store build stops with an error if `VITE_API_URL` or `VITE_WEB_APP_URL` is missing, isn't https
  or points to localhost, so a package that would send users to localhost can't be built.

- The store assigns the extension ID on the first upload. Add `https://<id>.chromiumapp.org/oauth2` to the
  OAuth client's redirect URIs and `chrome-extension://<id>` to `cors_origins` (Terraform). The build
  doesn't contain the ID, so no rebuild is needed.
- `build:store` writes to the same `dist` folder. Run `build` (or `local`) before loading `dist` unpacked
  again, or the unpacked extension keeps calling production.

### Extension: build the store package with CI

`.github/workflows/extension-release.yml` builds the store package from `main`; uploading it to the
stores stays manual. Run it by hand: **Actions → Extension release → Run workflow**, branch `main`.

1. Raise `version` in `public/manifest.json` and merge it to `main`.
2. Run the workflow. It checks the version, builds with the production URLs, checks that
   `host_permissions` is only the production host, saves the package as an artifact on the run page
   and tags the commit `ext-v<version>`. A version that already has its tag is refused.
3. Download `blipfer-extension-<version>` under **Artifacts** (it's the store zip, `manifest.json` at
   the top) and upload it in the Chrome Web Store / Edge Add-ons dashboards.

- Artifacts are kept for 90 days; the tag lets you rebuild any version from its commit.
- To build the same version again (e.g. before it was uploaded), delete its tag first.
- Versions uploaded by hand before this workflow have no tag: add it once (e.g.
  `git tag ext-v1.1.0 <commit> && git push origin ext-v1.1.0`).

### Filtering (run a single package)

```bash
pnpm --filter api build
pnpm --filter apply-radar-extension build
```

## Shared code

Both packages are **source-only**: they export their TypeScript directly (no build step),
so Vite apps always compile the current code. Their `build` script is just a type check.

### `packages/shared` — `@apply-radar/shared`

Framework-free model and helpers, aligned with the API:

- `Application`, `Interview` — field names follow the API (`name`, `url`, `scheduledAt`, …);
  dates are ISO strings. `position`, `favorite` and interview `name` / `locationLink` are
  optional fields.
- `ApplicationStatus` — `PENDING | INTERVIEW | OFFERED | REJECTED` (same values as the Prisma enum),
  `getStatusLabel()`.
- Date helpers: `toDateInputValue`, `fromDateInputValue`, `getDaysSince`, `formatDaysAgo`.

```ts
import { ApplicationStatus, type Application } from "@apply-radar/shared";
```

### `packages/ui` — `@apply-radar/ui`

Generic React + Tailwind components (dialog, alert dialog, select, dropdown menu, tooltip,
popover, switch, checkbox, input number, button) and `ApplicationStatusIcon`.
React is a peer dependency.

To use it in an app:

1. Add `"@apply-radar/ui": "workspace:*"` (and `@apply-radar/shared`) to the app's dependencies.
2. In the app's Tailwind entry CSS, after `@import "tailwindcss";`:

   ```css
   @import "@apply-radar/ui/styles.css"; /* radar icon keyframes, tokens, utilities */
   @source "<relative path>/packages/ui/src"; /* so Tailwind generates the classes the components use */
   ```

3. In Vite config: `resolve: { dedupe: ["react", "react-dom"] }`.

```tsx
import { Dialog, DialogContent, Button } from "@apply-radar/ui";
```
