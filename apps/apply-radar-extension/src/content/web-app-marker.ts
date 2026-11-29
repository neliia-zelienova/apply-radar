// Content script on the web app's pages (manifest entry added at build, see
// vite.config.ts): tells the page the extension is installed, so it hides its
// "Get extension" button. Keep it import-free: content scripts are classic scripts.
document.documentElement.dataset.applyRadarExtension = chrome.runtime.getManifest().version;
