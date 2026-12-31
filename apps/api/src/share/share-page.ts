import { CARD_SIZES, escapeXml } from './share-card';
import {
  headline,
  kicker,
  statsLine,
  type ShareSnapshot,
} from './share-snapshot';

/*
 * The public page of a share link (/r/<code>): the picture, its words, and
 * the tags LinkedIn, X and Threads read for the link preview. Self-contained:
 * no scripts, no outside resources (the page's CSP allows only its own image).
 */

/** For HTML: like escapeXml, but with &#39; (some link preview parsers don't know &apos;). */
const escape = (text: string) => escapeXml(text).replace(/&apos;/g, '&#39;');

/** Headers for the public pages: never cached or indexed, nothing else loads. */
export const PAGE_HEADERS: Record<string, string> = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Content-Security-Policy':
    "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};

/** Headers for the link preview picture: cached for a few minutes (posts fetch it a lot). */
export const IMAGE_HEADERS: Record<string, string> = {
  'Content-Type': 'image/png',
  // Not `public`: a CDN would keep serving it after the owner stops sharing.
  // Link preview crawlers keep their own copy anyway.
  'Cache-Control': 'private, max-age=300',
  'X-Robots-Tag': 'noindex',
  'X-Content-Type-Options': 'nosniff',
};

const COLORS = {
  light: {
    bg: '#f0f4f8',
    text: '#0f172a',
    muted: '#475569',
    accent: '#0f766e',
    card: '#ffffff',
  },
  dark: {
    bg: '#07091a',
    text: '#f1f5f9',
    muted: '#94a3b8',
    accent: '#5eead4',
    card: '#0f1829',
  },
};

const layout = (
  title: string,
  head: string,
  body: string,
  theme: 'light' | 'dark',
) => {
  const c = COLORS[theme];
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${escape(title)}</title>
${head}
<style>
  *{box-sizing:border-box}
  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:${c.bg};color:${c.text};font-family:Roboto,system-ui,-apple-system,"Segoe UI",Helvetica,Arial,sans-serif}
  main{width:100%;max-width:760px;text-align:center}
  img{display:block;width:100%;height:auto;border-radius:16px;box-shadow:0 20px 50px -25px rgba(13,148,136,.45)}
  h1{font-size:clamp(22px,4vw,30px);margin:28px 0 8px}
  p{margin:0 0 6px;color:${c.muted};font-size:16px;line-height:1.5}
  a.cta{display:inline-block;margin-top:22px;padding:12px 20px;border-radius:999px;background:${c.accent};color:${c.bg};font-weight:700;text-decoration:none}
  a.cta:focus-visible{outline:3px solid ${c.accent};outline-offset:3px}
</style>
</head>
<body>
<main>
${body}
</main>
</body>
</html>`;
};

export const sharePageHtml = (
  snapshot: ShareSnapshot,
  {
    url,
    imageUrl,
    homeUrl,
  }: { url: string; imageUrl: string; homeUrl: string },
) => {
  const [first, second] = headline(snapshot);
  const title = `${first} ${second}`;
  const description = `${kicker(snapshot)}: ${statsLine(snapshot)}. Tracked with Blipfer.`;
  const { width, height } = CARD_SIZES.link;
  const head = [
    `<meta name="description" content="${escape(description)}">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="Blipfer">`,
    `<meta property="og:title" content="${escape(title)}">`,
    `<meta property="og:description" content="${escape(description)}">`,
    `<meta property="og:url" content="${escape(url)}">`,
    `<meta property="og:image" content="${escape(imageUrl)}">`,
    `<meta property="og:image:type" content="image/png">`,
    `<meta property="og:image:width" content="${width}">`,
    `<meta property="og:image:height" content="${height}">`,
    `<meta property="og:image:alt" content="${escape(`A job search radar: ${statsLine(snapshot)}`)}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:title" content="${escape(title)}">`,
    `<meta name="twitter:description" content="${escape(description)}">`,
    `<meta name="twitter:image" content="${escape(imageUrl)}">`,
  ].join('\n');
  const body = [
    // Relative: the CSP allows only this origin's images.
    `<img src="${escape(new URL(imageUrl).pathname)}" width="${width}" height="${height}" alt="${escape(`${title}. ${statsLine(snapshot)}.`)}">`,
    `<h1>${escape(title)}</h1>`,
    `<p>${escape(`${kicker(snapshot)} · ${statsLine(snapshot)}`)}</p>`,
    `<a class="cta" href="${escape(homeUrl)}">Track your job search with Blipfer</a>`,
  ].join('\n');
  return layout(`${title} · Blipfer`, head, body, snapshot.theme);
};

export const notFoundPageHtml = (homeUrl: string) =>
  layout(
    'Not shared anymore · Blipfer',
    '',
    [
      `<h1>This link isn't shared anymore</h1>`,
      `<p>Its owner stopped sharing it, or the address is wrong.</p>`,
      `<a class="cta" href="${escape(homeUrl)}">Go to Blipfer</a>`,
    ].join('\n'),
    'light',
  );
