import { useEffect, useState } from "react";
import { config } from "../config";

type StoreBrowser = keyof typeof config.extensionStores;

type UserAgentData = {
  brands: { brand: string }[];
  mobile: boolean;
  platform: string;
};

/**
 * The store this browser installs extensions from: Edge Add-ons for Edge, the
 * Chrome Web Store for Chrome and other desktop Chromium browsers (Brave,
 * Vivaldi, Arc, Opera…). Null where the extension can't be installed: phones
 * and tablets (mobile browsers don't run extensions), Firefox and Safari.
 */
const detectStoreBrowser = (): StoreBrowser | null => {
  const data = (navigator as Navigator & { userAgentData?: UserAgentData }).userAgentData;
  if (data) {
    // Client Hints exist only in Chromium browsers.
    if (data.mobile || data.platform === "Android") return null;
    return data.brands.some((b) => b.brand === "Microsoft Edge") ? "edge" : "chrome";
  }
  // No Client Hints (Firefox, Safari, or not a secure context): the user agent string.
  const ua = navigator.userAgent;
  if (/Mobi|Android|iPhone|iPad/.test(ua)) return null;
  // iPadOS reports itself as a Mac; a touch screen gives it away.
  if (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) return null;
  if (/\bEdg\//.test(ua)) return "edge";
  if (/\bChrome\//.test(ua)) return "chrome";
  return null;
};

/** Whether this browser can install the extension at all (desktop Chromium). */
export const useCanInstallExtension = () => useState(detectStoreBrowser)[0] !== null;

/** Set on <html> by the extension's content script (apps/apply-radar-extension/src/content). */
const MARKER = "data-apply-radar-extension";

/** Whether the extension is installed: it marks the page, also later if installed while open. */
const useExtensionInstalled = () => {
  const [installed, setInstalled] = useState(() => document.documentElement.hasAttribute(MARKER));
  useEffect(() => {
    if (installed) return;
    const root = document.documentElement;
    const observer = new MutationObserver(() => {
      if (root.hasAttribute(MARKER)) setInstalled(true);
    });
    observer.observe(root, { attributes: true, attributeFilter: [MARKER] });
    return () => observer.disconnect();
  }, [installed]);
  return installed;
};

/**
 * The extension's store page for this browser, or null: the browser can't
 * install it, it's already installed, or that store's link isn't configured.
 */
export const useExtensionStoreUrl = (): string | null => {
  const installed = useExtensionInstalled();
  const [browser] = useState(detectStoreBrowser);
  if (installed || !browser) return null;
  return config.extensionStores[browser];
};
