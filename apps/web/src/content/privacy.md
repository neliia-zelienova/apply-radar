_Last updated: 28 December 2026_

Blipfer (formerly Apply Radar) is a small, free project for keeping track of job applications: a web app and a browser extension. This page explains what data it handles, why, and how you can delete it.

**In short:** Blipfer keeps only what you enter, so it can show it back to you. No ads, no analytics, no tracking, and your data is never sold.

## Two ways to use it

- **Device only (extension):** your applications stay in the extension's storage in your browser. Nothing is sent to Blipfer's servers.
- **Signed in with Google:** your applications are saved to your account, so the web app and the extension show the same data.

## What is stored when you sign in

- **Your Google account ID.** When you sign in with Google, Blipfer receives your Google account ID, email address, name and profile photo link. Only the account ID is stored in the database, to recognise you next time.
- **Your name, email and photo link** are kept only inside your sign-in tokens, to show who is signed in. They are not stored in the database.
- **What you enter:** your applications (company, position, link, status, notes, dates, favourite and archived flags), your interviews (name, date and time, location or meeting link, notes) and your avatar settings.

## Adding an application from a job page

- **From this page (extension):** the extension reads the job posting in your current tab, in your own browser, to fill in the "Add application" form. Nothing is saved until you press Save.
- **Add by link (web app):** Blipfer's server opens the public page at the link you give it and reads it the same way.
- **AI suggestions:** when you are signed in, the page's link, title and visible text are sent to Anthropic's Claude API, to guess missing fields and write a short summary. Under Anthropic's commercial terms, this content isn't used to train their models. Blipfer doesn't keep the page text: only the fields you save.

## AI agents (MCP)

- **Your choice:** you can connect your own AI agent (for example Claude Code) to Blipfer under **AI agents** in the web app's account menu. Nothing is shared with an agent unless you create a token.
- **What it can do:** with your token, the agent can read your applications, interviews and job searches and, if you allow it, add and change them. It can't delete anything, and it can't see other people's data.
- **Tokens:** Blipfer stores only a fingerprint (hash) of each token, with its name, access level, expiry date and roughly when it was last used. Revoke a token any time; agents using it stop working immediately.
- **Your agent's AI service:** what the agent reads is sent to the AI service you use it with (for example Anthropic, for Claude Code), under that service's terms. Blipfer doesn't control what the agent does with it.
- **Adding from a link:** when an agent adds a job from a link, the page is read the same way as **Add by link** above.

## Sharing your radar

- **Your choice:** nothing is public unless you press **Create public link** in **Share** on the dashboard. Downloading the picture shares nothing.
- **What a link shows:** a picture of one job search: how long it ran, how many applications, interviews and offers, and each application's stage and age as a dot on the radar. It also shows a name you type, and the company of your offer, only if you choose to add them. Other company names, positions, links, summaries, notes and interviews are never included.
- **Who can see it:** anyone with the link, including the sites you post it on (LinkedIn, X, Threads), which fetch the picture to show a preview. The page asks search engines not to index it.
- **What is stored:** for each link, a copy of what the picture shows, made when you create the link, so it doesn't change later. Sharing again after your search changes makes a new link; older links keep showing their own picture.
- **Stopping:** **Stop sharing** turns off every link of that search right away; they show "not found". Sites you posted on may keep their saved preview for a while. Links are deleted with the search, or with **Delete my data**.

## Cookies and browser storage

- **One cookie:** a secure, HttpOnly sign-in cookie that keeps you signed in for up to 30 days. It is removed when you sign out.
- **Browser storage:** the web app remembers display preferences (theme, radar effects, whether the overview is open) on your device. The extension stores your settings, and in device-only mode your applications.
- **No advertising or analytics cookies,** and no third-party trackers.

## Where your data is kept

- **The app and API** run on Google Cloud (Cloud Run and Firebase Hosting) in the European Union (Netherlands).
- **The database** is hosted by Neon in the European Union (Frankfurt).
- **Server logs:** Google Cloud records basic request logs (IP address, browser, time, requested address) to keep the service running and secure. They are kept for a limited time, 30 days by default.

## Who else processes it

Blipfer does not sell, rent or share your data, and does not use it for advertising. It relies only on these service providers to run:

- **Google:** sign-in, and hosting (Google Cloud, Firebase)
- **Neon:** database hosting
- **Anthropic:** AI suggestions, only for the job page text described above

## Google user data

Blipfer uses the information it receives from Google (your account ID, name, email and profile photo link) only to sign you in and to show who is signed in. It is not used for advertising, not sold, and not shared with anyone else. Blipfer's use of information received from Google APIs adheres to the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including the Limited Use requirements.

## How long it is kept, and deleting it

- Your data is kept until you delete it.
- **Delete my data** (in the web app's account menu or the extension's settings) deletes your account and all your applications and interviews right away.
- Deleted data can remain in the database provider's short restore history for a few days, and is then gone.
- Device-only data is removed when you clear the extension's data or uninstall it.

## Your choices and rights

- **See your data:** everything stored about you is what you see in the app.
- **Delete it:** use **Delete my data**, as above.
- **Questions or requests:** open an issue at [github.com/neliia-zelienova/apply-radar/issues](https://github.com/neliia-zelienova/apply-radar/issues). Issues are public, so don't include personal details there; you'll get a reply about how to continue privately.

## Children

Blipfer is not meant for children under 16.

## Changes

If this policy changes, the new version will be posted on this page, with a new date at the top.
