const read = (value: unknown) =>
  typeof value === "string" && value.trim() ? value.trim() : null;

const apiUrl = read(import.meta.env.VITE_API_URL);
const googleClientId = read(import.meta.env.VITE_GOOGLE_OAUTH_CLIENT_ID);
// Optional: without a link, that browser gets no "Get extension" button.
const chromeStoreUrl = read(import.meta.env.VITE_CHROME_WEB_STORE_URL);
const edgeStoreUrl = read(import.meta.env.VITE_EDGE_ADDONS_URL);

/** Env variables (from apps/web/.env) that are missing; shown on the config error page. */
export const missingConfig: string[] = [
  ...(apiUrl ? [] : ["VITE_API_URL"]),
  ...(googleClientId ? [] : ["VITE_GOOGLE_OAUTH_CLIENT_ID"]),
];

export const config = {
  apiUrl: apiUrl ?? "",
  googleClientId: googleClientId ?? "",
  /** The extension's store pages, by browser. */
  extensionStores: { chrome: chromeStoreUrl, edge: edgeStoreUrl },
};
