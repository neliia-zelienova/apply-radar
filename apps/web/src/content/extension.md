The extension is where Blipfer does most of its work: it opens next to the job you're reading and saves it without leaving the page.

## Add a job from any page

Open the popup (or the side panel) on a job posting and choose **Add from this page**, or right-click the page and pick **Add this job to Blipfer**. The company, position and link are filled in for you. Check them, pick a status and save.

With a Google account, AI also writes a short summary of the role into the notes. Without one, the form is filled from the job data the page itself provides.

## Keyboard shortcuts

- **Cmd+B** (Mac) or **Ctrl+B**: open the popup
- **Cmd+Shift+O** (Mac) or **Ctrl+Shift+O**: open the side panel

## With or without an account

- **Without an account**, applications are saved in this browser only.
- **With Google**, they sync across your browsers and show up in the web dashboard. The dashboard button in the extension header opens it.

## Install

The extension isn't in the Chrome Web Store yet. To try it now:

1. Build it from the project: `pnpm --filter apply-radar-extension build` (the build lands in `apps/apply-radar-extension/dist`).
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the build folder.
4. Pin Blipfer to the toolbar.
