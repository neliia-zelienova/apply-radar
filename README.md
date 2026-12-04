# apply-radar

Monorepo for Apply Radar.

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

The web app is on **Firebase Hosting** (`<site>.web.app`), configured in `apps/web/firebase.json`.
Hosting serves the built web app and forwards every `/api/**` request to the Cloud Run `api` service,
so in production the web app and the API share one origin:

- The refresh cookie is first-party, so browsers that block third-party cookies (Safari, Firefox,
  Chrome incognito) keep you signed in after a reload.
- The web app needs no CORS; `CORS_ORIGINS` only lists the store extension
  (`chrome-extension://<id>`).
- Hosting drops every request cookie except one named `__session`, so production sets
  `REFRESH_COOKIE_NAME=__session` on the API (Terraform, `infra/main.tf`).
- The production web build uses `VITE_API_URL=/api`. The production extension build uses
  `VITE_API_URL=https://<site>.web.app/api` and `VITE_WEB_APP_URL=https://<site>.web.app`.
- Every other path (`/dashboard`, `/about`, `/oauth2`, …) gets `index.html`, because the web app is a
  single-page app. Vite's dev server and `vite preview` do the same locally.
- Requests from Hosting to Cloud Run time out after 60 seconds.

CI deploys the API first and then the web app (`firebase deploy --only hosting`), on every push to
`main`. To try the Hosting rules locally: `pnpm --filter apply-radar-web build`, then
`npx firebase-tools emulators:start --only hosting` from `apps/web`.

### Editing the public pages (no deploy)

The text of `/about`, `/extension`, `/privacy` and `/terms` lives in the `pages` table as Markdown (`slug`, `title`, `body`).
Edit it in the Neon SQL editor or Prisma Studio (`pnpm --filter api exec prisma studio`);
the API caches each page for 60 seconds, and browsers for another 60, so a change shows up within
about two minutes. Raw HTML in the Markdown is shown as text; links starting with `/` stay in the app.

```sql
UPDATE pages SET body = $md$
Your **Markdown** here.

## A section
- a point
$md$ WHERE slug = 'about';
```

A new page is one row (`INSERT INTO pages (slug, title, body) VALUES (...)`) plus a route in
`apps/web/src/App.tsx`.

`/privacy` and `/terms` are the privacy policy and terms of service the Google OAuth consent screen
and the Chrome Web Store link to (the footer links them on every public page). When you change what
data the app collects or where it's sent, update `/privacy` and its "Last updated" date.

### Add an application from a job page (extension)

"From this page" in the extension header, or right-click → **Add this job to Apply Radar** on any page,
opens the "Add application" form pre-filled from the job posting in the current tab. Nothing is saved
until you review it and press Save.

- The page is read in your own browser tab (no request is sent to the job site), so pages behind a login
  or bot protection work too. The toolbar icon and the context menu grant access to that tab only; from the
  side panel the extension asks once per site.
- Company, position, employment type and location come from the page's schema.org `JobPosting` data when
  it has one, otherwise from the title and text.
- If the API has `ANTHROPIC_API_KEY` set (model `claude-haiku-4-5` by default, `ANTHROPIC_MODEL` to change),
  signed-in users also get a one-line summary and better guesses for missing fields. Without a key this step
  is skipped.
- Notes end with the work mode / employment type / location line and "Added from link".

End-to-end check (built extension in Chromium, mocked API, local test pages):
`pnpm --filter apply-radar-extension build && pnpm --filter apply-radar-extension test:e2e`
(first time: `npx playwright install chromium`).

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
