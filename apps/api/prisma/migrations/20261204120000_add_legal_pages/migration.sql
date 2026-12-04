-- Starting content for /privacy and /terms (Markdown). Edit it in the DB later;
-- ON CONFLICT keeps edits if this runs against a DB that already has the rows.
INSERT INTO "pages" ("slug", "title", "body") VALUES
('privacy', 'Privacy Policy', $md$
_Last updated: 4 December 2026_

Apply Radar is a small, free project for keeping track of job applications: a web app and a browser extension. This page explains what data it handles, why, and how you can delete it.

**In short:** Apply Radar keeps only what you enter, so it can show it back to you. No ads, no analytics, no tracking, and your data is never sold.

## Two ways to use it

- **Device only (extension):** your applications stay in the extension's storage in your browser. Nothing is sent to Apply Radar's servers.
- **Signed in with Google:** your applications are saved to your account, so the web app and the extension show the same data.

## What is stored when you sign in

- **Your Google account ID.** When you sign in with Google, Apply Radar receives your Google account ID, email address, name and profile photo link. Only the account ID is stored in the database, to recognise you next time.
- **Your name, email and photo link** are kept only inside your sign-in tokens, to show who is signed in. They are not stored in the database.
- **What you enter:** your applications (company, position, link, status, notes, dates, favourite and archived flags), your interviews (name, date and time, location or meeting link, notes) and your avatar settings.

## Adding an application from a job page

- **From this page (extension):** the extension reads the job posting in your current tab, in your own browser, to fill in the "Add application" form. Nothing is saved until you press Save.
- **Add by link (web app):** Apply Radar's server opens the public page at the link you give it and reads it the same way.
- **AI suggestions:** when you are signed in, the page's link, title and visible text are sent to Anthropic's Claude API, to guess missing fields and write a short summary. Under Anthropic's commercial terms, this content isn't used to train their models. Apply Radar doesn't keep the page text: only the fields you save.

## Cookies and browser storage

- **One cookie:** a secure, HttpOnly sign-in cookie that keeps you signed in for up to 30 days. It is removed when you sign out.
- **Browser storage:** the web app remembers display preferences (theme, radar effects, whether the overview is open) on your device. The extension stores your settings, and in device-only mode your applications.
- **No advertising or analytics cookies,** and no third-party trackers.

## Where your data is kept

- **The app and API** run on Google Cloud (Cloud Run and Firebase Hosting) in the European Union (Netherlands).
- **The database** is hosted by Neon in the European Union (Frankfurt).
- **Server logs:** Google Cloud records basic request logs (IP address, browser, time, requested address) to keep the service running and secure. They are kept for a limited time, 30 days by default.

## Who else processes it

Apply Radar does not sell, rent or share your data, and does not use it for advertising. It relies only on these service providers to run:

- **Google:** sign-in, and hosting (Google Cloud, Firebase)
- **Neon:** database hosting
- **Anthropic:** AI suggestions, only for the job page text described above

## Google user data

Apply Radar uses the information it receives from Google (your account ID, name, email and profile photo link) only to sign you in and to show who is signed in. It is not used for advertising, not sold, and not shared with anyone else. Apply Radar's use of information received from Google APIs adheres to the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including the Limited Use requirements.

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

Apply Radar is not meant for children under 16.

## Changes

If this policy changes, the new version will be posted on this page, with a new date at the top.
$md$),
('terms', 'Terms of Service', $md$
_Last updated: 4 December 2026_

These terms apply when you use the Apply Radar web app or browser extension. By using them, you agree to these terms. The [Privacy Policy](/privacy) explains how your data is handled.

## The service

- **Free:** Apply Radar is a free, personal project for keeping track of your job applications.
- **No guarantees:** it is provided "as is", without warranties of any kind. It may have bugs, be unavailable at times, or change.
- **Changes:** features may be changed or removed, and the service may be suspended or shut down. If it is shut down, there will be a notice in advance where possible, so you can save your data.

## Your account

- **Signing in:** you sign in with your Google account. Keep it secure, because anyone with access to it can see your Apply Radar data.
- **Deleting it:** you can delete your account and all its data at any time with **Delete my data**.

## Your content

- **It's yours:** you keep all rights to the applications, notes and other content you add.
- **Permission to store it:** you allow Apply Radar to store and process your content only to provide the service to you.
- **Your responsibility:** you are responsible for what you add, and for having the right to add it.

## AI suggestions

Suggestions made with AI (fields filled in from a job page, summaries) can be wrong or incomplete. Check them before you save.

## Acceptable use

Please don't:

- use Apply Radar for anything illegal, or to store content you have no right to store
- try to access other people's data, or break or get around its security
- overload the service, or use it in an automated way (for example, sending large numbers of requests or using **Add by link** to crawl websites)
- use **Add by link** to read pages you aren't allowed to access

Accounts that break these rules may be suspended or removed.

## Liability

To the extent the law allows, Apply Radar is not liable for any indirect or consequential loss, or for loss of data, from using or not being able to use the service. Keep your own copy of anything important. Nothing in these terms limits rights you have under the law that can't be limited.

## Changes to these terms

If these terms change, the new version will be posted on this page, with a new date at the top. If you keep using Apply Radar after a change, you accept the new terms.

## Contact

Questions about these terms: open an issue at [github.com/neliia-zelienova/apply-radar/issues](https://github.com/neliia-zelienova/apply-radar/issues).
$md$)
ON CONFLICT ("slug") DO NOTHING;
