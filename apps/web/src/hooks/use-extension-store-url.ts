import { useEffect, useState } from "react";
import { config } from "../config";

type StoreBrowser = keyof typeof config.extensionStores;

type UserAgentData = {
  brands: { brand: string }[];
  mobile: boolean;
  platform: string;
};

/** Desktop Chrome or Edge (the browsers the extension is published for); null otherwise. */
const detectStoreBrowser = (): StoreBrowser | null => {
  const data = (navigator as Navigator & { userAgentData?: UserAgentData }).userAgentData;
  if (data) {
    if (data.mobile || data.platform === "Android") return null;
    const brands = data.brands.map((b) => b.brand);
    if (brands.includes("Microsoft Edge")) return "edge";
    if (brands.includes("Google Chrome")) return "chrome";
    return null; // Other Chromium browsers (Brave, Opera, …) report their own brand.
  }
  // No Client Hints (e.g. not a secure context): fall back to the user agent string.
  const ua = navigator.userAgent;
  if (/Mobi|Android|iPhone|iPad/.test(ua)) return null;
  if (/\bEdg\//.test(ua)) return "edge";
  if (/\bChrome\//.test(ua) && !/\b(OPR|Brave|Vivaldi|YaBrowser|SamsungBrowser)\b/.test(ua)) {
    return "chrome";
  }
  return null;
};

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
 * The extension's store page for this browser, or null: not desktop Chrome or
 * Edge, the extension is already installed, or that store's link isn't configured.
 */
export const useExtensionStoreUrl = (): string | null => {
  const installed = useExtensionInstalled();
  const [browser] = useState(detectStoreBrowser);
  if (installed || !browser) return null;
  return config.extensionStores[browser];
};
