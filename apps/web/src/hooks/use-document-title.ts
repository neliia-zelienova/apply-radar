import { useEffect } from "react";

const APP_NAME = "Blipfer";

/**
 * Sets the tab title, e.g. "Dashboard · Blipfer"; just the app name without
 * one, and as-is when it already names the app ("About Blipfer").
 */
export const useDocumentTitle = (title?: string) => {
  useEffect(() => {
    document.title = !title
      ? APP_NAME
      : title.includes(APP_NAME)
        ? title
        : `${title} · ${APP_NAME}`;
  }, [title]);
};
