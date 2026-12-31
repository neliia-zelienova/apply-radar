const PROTOCOL = /^[a-z][a-z\d+.-]*:\/\//i;

/**
 * An interview's "Location or Link" holds a meeting link or a plain address.
 * It's treated as a link when it has a protocol ("https://…"), or is a single
 * word with a slash or a domain ending ("zoom.us/j/123"). Anything with spaces
 * and no protocol is an address ("Main St. 5/2, Berlin").
 */
export const looksLikeLink = (value: string) => {
  const v = value.trim();
  if (!v) return false;
  if (PROTOCOL.test(v)) return true;
  return !/\s/.test(v) && (v.includes("/") || /\.[a-z]{2,}$/i.test(v));
};

/**
 * A web link the browser can open: http(s), with a host that has a dot.
 * Uses the URL parser, so percent-encoded links (Teams, Outlook) pass.
 * Without a protocol, https:// is assumed.
 */
export const isValidLink = (value: string) => {
  const v = value.trim();
  try {
    const url = new URL(PROTOCOL.test(v) ? v : `https://${v}`);
    return (
      (url.protocol === "https:" || url.protocol === "http:") &&
      /^[^.]+(\.[^.]+)+$/.test(url.hostname)
    );
  } catch {
    return false;
  }
};

/** Empty, an address, or a valid link. */
export const isValidLocationLink = (value: string) =>
  !looksLikeLink(value) || isValidLink(value);
