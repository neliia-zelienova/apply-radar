import { Puzzle } from "lucide-react";
import { buttonClasses } from "@apply-radar/ui";
import { useExtensionStoreUrl } from "../hooks/use-extension-store-url";

/**
 * "Get extension" in the header, linking to the store: only in desktop
 * Chromium browsers without the extension. Icon only on narrow windows.
 */
export const GetExtensionButton = () => {
  const url = useExtensionStoreUrl();
  if (!url) return null;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Get the Apply Radar extension"
      title="Get the Apply Radar extension"
      className={buttonClasses({
        variant: "outline",
        size: "sm",
        className: "max-sm:w-9 max-sm:px-0",
      })}
    >
      <Puzzle className="h-4 w-4" />
      <span className="max-sm:hidden">Get extension</span>
    </a>
  );
};
