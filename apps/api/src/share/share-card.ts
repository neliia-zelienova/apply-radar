import {
  angleForDays,
  groupBlips,
  layoutBlips,
  polarToPercent,
  TIME_TICKS,
  type LayoutItem,
} from './radar-layout';
import {
  headline,
  kicker,
  type ShareSnapshot,
  type ShareStatus,
  type ShareTheme,
} from './share-snapshot';

/*
 * The shared picture as an SVG string (turned into a PNG by ShareRenderer).
 * Pure: the same snapshot, format and theme always give the same SVG. The
 * radar is drawn like the dashboard's, frozen (no sweep animation).
 */

export type CardFormat = 'square' | 'portrait' | 'landscape' | 'link';

export const CARD_FORMATS: readonly CardFormat[] = [
  'square',
  'portrait',
  'landscape',
  'link',
];

/** Pixel size per format: 1:1, 4:5, 16:9 and the link preview (1.91:1, as LinkedIn/X/Threads want). */
export const CARD_SIZES: Record<CardFormat, { width: number; height: number }> =
  {
    square: { width: 1080, height: 1080 },
    portrait: { width: 1080, height: 1350 },
    landscape: { width: 1920, height: 1080 },
    link: { width: 1200, height: 630 },
  };

/** The bundled font (see ShareRenderer); only these two weights exist. */
const FONT = 'Roboto';

interface Palette {
  bg: string;
  glow: string;
  text: string;
  muted: string;
  accent: string;
  scope: [string, string, string];
  scopeEdge: string;
  ring: string;
  ringLabel: string;
  ringLabelBg: string;
  cross: string;
  tick: string;
  tickLabel: string;
  sweep: string;
  groupRing: string;
}

const PALETTES: Record<ShareTheme, Palette> = {
  light: {
    bg: '#f0f4f8',
    glow: 'rgba(20,184,166,0.16)',
    text: '#0f172a',
    muted: '#475569',
    accent: '#0f766e',
    scope: ['#ffffff', '#f1fbf9', '#e3f4f1'],
    scopeEdge: 'rgba(13,148,136,0.30)',
    ring: 'rgba(13,148,136,0.25)',
    ringLabel: 'rgba(15,118,110,0.85)',
    ringLabelBg: '#f3fbfa',
    cross: 'rgba(13,148,136,0.15)',
    tick: 'rgba(13,148,136,0.45)',
    tickLabel: 'rgba(15,118,110,0.75)',
    sweep: '20,184,166',
    groupRing: 'rgba(255,255,255,0.75)',
  },
  dark: {
    bg: '#07091a',
    glow: 'rgba(45,212,191,0.12)',
    text: '#f1f5f9',
    muted: '#94a3b8',
    accent: '#5eead4',
    scope: ['#0d1a2e', '#0a1324', '#07101f'],
    scopeEdge: 'rgba(45,212,191,0.28)',
    ring: 'rgba(94,234,212,0.20)',
    ringLabel: 'rgba(94,234,212,0.75)',
    ringLabelBg: '#0b1528',
    cross: 'rgba(94,234,212,0.12)',
    tick: 'rgba(94,234,212,0.40)',
    tickLabel: 'rgba(94,234,212,0.65)',
    sweep: '45,212,191',
    groupRing: 'rgba(2,6,23,0.55)',
  },
};

/** Blip colors, as on the dashboard (BLIP_DOT in @apply-radar/ui). */
const BLIP: Record<ShareStatus, { fill: string; glow: string; text: string }> =
  {
    PENDING: { fill: '#fbbf24', glow: 'rgba(251,191,36,0.6)', text: '#451a03' },
    INTERVIEW: {
      fill: '#2dd4bf',
      glow: 'rgba(45,212,191,0.65)',
      text: '#042f2e',
    },
    OFFERED: {
      fill: '#10b981',
      glow: 'rgba(16,185,129,0.65)',
      text: '#022c22',
    },
    REJECTED: {
      fill: 'rgba(239,68,68,0.85)',
      glow: 'rgba(239,68,68,0.45)',
      text: '#ffffff',
    },
  };

export const escapeXml = (text: string) =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

const n = (value: number) => Math.round(value * 100) / 100;

// ---------------------------------------------------------------------------
// Text width (there's no layout engine here, so estimate from Roboto's widths)
// ---------------------------------------------------------------------------

const charWidth = (ch: string, bold: boolean) => {
  let w: number;
  if (ch === ' ') w = 0.25;
  else if (/[iljI.,:;'!|]/.test(ch)) w = 0.27;
  else if (/[ftr()[\]-]/.test(ch)) w = 0.36;
  else if (/[mwMW]/.test(ch)) w = 0.88;
  else if (/[A-Z]/.test(ch)) w = 0.66;
  else if (/[0-9]/.test(ch)) w = 0.57;
  else if (/[a-z]/.test(ch)) w = 0.54;
  // Anything else (other scripts, emoji): wide, to be safe.
  else w = 0.9;
  return bold ? w * 1.04 : w;
};

/** Estimated width of `text` at `size` px (a little generous). */
export const textWidth = (
  text: string,
  size: number,
  { bold = false, spacing = 0 } = {},
) =>
  [...text].reduce((sum, ch) => sum + charWidth(ch, bold) * size + spacing, 0) *
  1.04;

/** The size that fits `maxWidth` (not above `base`); below `min` the text is cut with "…". */
export const fitText = (
  text: string,
  maxWidth: number,
  base: number,
  min: number,
  options: { bold?: boolean; spacing?: number } = {},
) => {
  const width = textWidth(text, base, options);
  if (width <= maxWidth) return { text, size: base };
  const size = (base * maxWidth) / width;
  if (size >= min) return { text, size };
  const chars = [...text];
  while (
    chars.length > 1 &&
    textWidth(`${chars.join('').trimEnd()}…`, min, options) > maxWidth
  ) {
    chars.pop();
  }
  return { text: `${chars.join('').trimEnd()}…`, size: min };
};

const textEl = (
  x: number,
  y: number,
  text: string,
  size: number,
  fill: string,
  {
    bold = false,
    anchor = 'start',
    spacing = 0,
  }: {
    bold?: boolean;
    anchor?: 'start' | 'middle' | 'end';
    spacing?: number;
  } = {},
) =>
  `<text x="${n(x)}" y="${n(y)}" font-family="${FONT}" font-size="${n(size)}" font-weight="${bold ? 700 : 400}"${
    spacing ? ` letter-spacing="${n(spacing)}"` : ''
  }${anchor !== 'start' ? ` text-anchor="${anchor}"` : ''} fill="${fill}">${escapeXml(text)}</text>`;

// ---------------------------------------------------------------------------
// The radar
// ---------------------------------------------------------------------------

/** Range rings (fraction of the radius), as on the dashboard: the closer to the center, the closer to an offer. */
const RINGS = [
  { radius: 0.28, label: 'OFFER' },
  { radius: 0.56, label: 'INTERVIEW' },
  { radius: 0.84, label: 'APPLIED' },
];

/** Where the sweep's bright edge is frozen (degrees clockwise from 12 o'clock). */
const SWEEP_AT = 62;

/** Spacing between blips and the grouping distance, in percent of the scope (as on a ~500px dashboard radar). */
const BLIP_GAP = 5;
const GROUP_WITHIN = 3.6;

/** Most items laid out one by one; spreading and grouping cost grows fast with the count. */
export const MAX_LAID_OUT = 150;

/**
 * The items to lay out, each with how many blips it stands for. Up to
 * MAX_LAID_OUT blips: one each, exactly as on the dashboard. Beyond that,
 * blips on the same ring and status and about the same age (same slice of
 * the dial, as narrow as fits) become one item, drawn as a number bubble.
 */
export const layoutUnits = (
  items: readonly LayoutItem[],
): { item: LayoutItem; count: number }[] => {
  if (items.length <= MAX_LAID_OUT) {
    return items.map((item) => ({ item, count: 1 }));
  }
  for (let step = 2; ; step *= 2) {
    const units = new Map<string, { item: LayoutItem; count: number }>();
    for (const item of items) {
      const slice = Math.floor(angleForDays(item.daysAgo) / step);
      const key = `${item.status}|${item.ring ?? ''}|${slice}`;
      const unit = units.get(key);
      if (unit) unit.count++;
      else units.set(key, { item, count: 1 });
    }
    if (units.size <= MAX_LAID_OUT || step >= 64) return [...units.values()];
  }
};

const radarSvg = (
  snapshot: ShareSnapshot,
  p: Palette,
  cx: number,
  cy: number,
  r: number,
  id: string,
) => {
  const at = (angle: number, radius: number) => {
    const { left, top } = polarToPercent(angle, radius);
    return { x: cx + ((left - 50) / 50) * r, y: cy + ((top - 50) / 50) * r };
  };
  const out: string[] = [];

  out.push(
    `<defs>`,
    `<radialGradient id="${id}-scope" cx="50%" cy="50%" r="50%">`,
    `<stop offset="0%" stop-color="${p.scope[0]}"/>`,
    `<stop offset="55%" stop-color="${p.scope[1]}"/>`,
    `<stop offset="100%" stop-color="${p.scope[2]}"/>`,
    `</radialGradient>`,
    `<clipPath id="${id}-clip"><circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}"/></clipPath>`,
    `<filter id="${id}-glow" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="${n(r * 0.014)}"/></filter>`,
    `</defs>`,
  );

  // The scope with its rim.
  out.push(
    `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}" fill="url(#${id}-scope)" stroke="${p.scopeEdge}" stroke-width="${n(r * 0.006)}"/>`,
  );

  // Sweep: a fading trail behind the bright edge (SVG has no conic gradient, so thin wedges).
  const sweep: string[] = [];
  const STEPS = 45;
  const TRAIL = 90;
  for (let i = 0; i < STEPS; i++) {
    const a1 = SWEEP_AT - TRAIL + (TRAIL / STEPS) * i;
    const a2 = a1 + TRAIL / STEPS + 0.3;
    const t = (i + 1) / STEPS;
    const opacity = 0.32 * t * t;
    const s = at(a1, 1.02);
    const e = at(a2, 1.02);
    sweep.push(
      `<path d="M${n(cx)} ${n(cy)}L${n(s.x)} ${n(s.y)}A${n(r * 1.02)} ${n(r * 1.02)} 0 0 1 ${n(e.x)} ${n(e.y)}Z" fill="rgba(${p.sweep},${n(opacity)})"/>`,
    );
  }
  const edge = at(SWEEP_AT, 1);
  out.push(
    `<g clip-path="url(#${id}-clip)">`,
    ...sweep,
    `<line x1="${n(cx)}" y1="${n(cy)}" x2="${n(edge.x)}" y2="${n(edge.y)}" stroke="rgba(${p.sweep},0.55)" stroke-width="${n(r * 0.006)}"/>`,
    `</g>`,
  );

  // Crosshair and rings.
  const reach = r * 0.94;
  out.push(
    `<line x1="${n(cx)}" y1="${n(cy - reach)}" x2="${n(cx)}" y2="${n(cy + reach)}" stroke="${p.cross}" stroke-width="${n(r * 0.004)}"/>`,
    `<line x1="${n(cx - reach)}" y1="${n(cy)}" x2="${n(cx + reach)}" y2="${n(cy)}" stroke="${p.cross}" stroke-width="${n(r * 0.004)}"/>`,
  );
  for (const ring of RINGS) {
    out.push(
      `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r * ring.radius)}" fill="none" stroke="${p.ring}" stroke-width="${n(r * 0.005)}"/>`,
    );
  }

  // Blips, spread and grouped like the dashboard's.
  const items = snapshot.blips.map((blip, i) => ({
    id: `b${String(i).padStart(4, '0')}`,
    status: blip.s,
    ring: blip.r,
    daysAgo: blip.d,
  }));
  const units = layoutUnits(items);
  const counts = new Map(units.map(({ item, count }) => [item.id, count]));
  const laidOut = units.map(({ item }) => item);
  const positions = layoutBlips(laidOut, BLIP_GAP);
  const groups = groupBlips(
    laidOut.map((item) => ({
      id: item.id,
      status: item.status,
      ...(positions.get(item.id) ?? { angle: 0, radius: 0.75 }),
    })),
    GROUP_WITHIN,
  );
  const dot = r * 0.026;
  const bubble = r * 0.05;
  for (const group of groups) {
    const { x, y } = at(group.angle, group.radius);
    const color = BLIP[group.status];
    const size = group.ids.reduce((sum, id) => sum + (counts.get(id) ?? 1), 0);
    if (size === 1) {
      out.push(
        `<circle cx="${n(x)}" cy="${n(y)}" r="${n(dot * 1.5)}" fill="${color.glow}" filter="url(#${id}-glow)"/>`,
        `<circle cx="${n(x)}" cy="${n(y)}" r="${n(dot)}" fill="${color.fill}"/>`,
      );
    } else {
      const label = String(size);
      const width = Math.max(
        bubble * 2,
        textWidth(label, bubble * 0.95, { bold: true }) + bubble,
      );
      out.push(
        `<rect x="${n(x - width / 2 - bubble * 0.2)}" y="${n(y - bubble * 1.2)}" width="${n(width + bubble * 0.4)}" height="${n(bubble * 2.4)}" rx="${n(bubble * 1.2)}" fill="${color.glow}" filter="url(#${id}-glow)"/>`,
        `<rect x="${n(x - width / 2)}" y="${n(y - bubble)}" width="${n(width)}" height="${n(bubble * 2)}" rx="${n(bubble)}" fill="${color.fill}" stroke="${p.groupRing}" stroke-width="${n(bubble * 0.16)}"/>`,
        textEl(x, y + bubble * 0.34, label, bubble * 0.95, color.text, {
          bold: true,
          anchor: 'middle',
        }),
      );
    }
  }

  // Ring labels on top of the blips, as on the dashboard.
  const labelSize = r * 0.052;
  for (const ring of RINGS) {
    const y = cy - r * ring.radius;
    const spacing = labelSize * 0.14;
    const width =
      textWidth(ring.label, labelSize, { bold: true, spacing }) +
      labelSize * 1.2;
    out.push(
      `<rect x="${n(cx - width / 2)}" y="${n(y - labelSize * 0.8)}" width="${n(width)}" height="${n(labelSize * 1.6)}" rx="${n(labelSize * 0.8)}" fill="${p.ringLabelBg}"/>`,
      textEl(cx, y + labelSize * 0.36, ring.label, labelSize, p.ringLabel, {
        bold: true,
        anchor: 'middle',
        spacing,
      }),
    );
  }

  // The center: an offer.
  out.push(
    `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r * 0.03)}" fill="rgba(20,184,166,0.5)" filter="url(#${id}-glow)"/>`,
    `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r * 0.017)}" fill="#14b8a6"/>`,
  );

  // Time around the rim: a short mark and the label just outside.
  const tickSize = r * 0.054;
  for (const tick of TIME_TICKS) {
    const a = at(tick.angle, 0.965);
    const b = at(tick.angle, 1.005);
    const label = at(tick.angle, 1.11);
    out.push(
      `<line x1="${n(a.x)}" y1="${n(a.y)}" x2="${n(b.x)}" y2="${n(b.y)}" stroke="${p.tick}" stroke-width="${n(r * 0.006)}"/>`,
      textEl(
        label.x,
        label.y + tickSize * 0.36,
        tick.label.toUpperCase(),
        tickSize,
        p.tickLabel,
        {
          bold: true,
          anchor: 'middle',
          spacing: tickSize * 0.1,
        },
      ),
    );
  }

  return out.join('');
};

/** Room the radar needs around its scope (time labels), as a factor of the radius. */
const RADAR_REACH = 1.16;

// ---------------------------------------------------------------------------
// The card
// ---------------------------------------------------------------------------

const brandMark = (x: number, y: number, size: number, p: Palette) => {
  // A tiny still scope, like the app's logo.
  const r = size / 2;
  const cx = x + r;
  const cy = y - r * 0.72;
  return [
    `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}" fill="${p.scope[1]}" stroke="rgba(20,184,166,0.6)" stroke-width="${n(r * 0.12)}"/>`,
    `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r * 0.62)}" fill="none" stroke="rgba(20,184,166,0.45)" stroke-width="${n(r * 0.08)}"/>`,
    `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r * 0.3)}" fill="none" stroke="rgba(20,184,166,0.45)" stroke-width="${n(r * 0.08)}"/>`,
    `<circle cx="${n(cx + r * 0.38)}" cy="${n(cy - r * 0.38)}" r="${n(r * 0.14)}" fill="#2dd4bf"/>`,
    `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r * 0.1)}" fill="#14b8a6"/>`,
  ].join('');
};

const STAT_COLORS = {
  applications: BLIP.PENDING.fill,
  interviews: BLIP.INTERVIEW.fill,
  offers: BLIP.OFFERED.fill,
};

const statsSvg = (
  s: ShareSnapshot,
  p: Palette,
  x: number,
  y: number,
  width: number,
  numberSize: number,
) => {
  const items = [
    {
      value: s.applications,
      one: 'application',
      color: STAT_COLORS.applications,
    },
    { value: s.interviews, one: 'interview', color: STAT_COLORS.interviews },
    // "0 offers" isn't worth posting: shown once there is one.
    ...(s.offers > 0
      ? [{ value: s.offers, one: 'offer', color: STAT_COLORS.offers }]
      : []),
  ];
  // Always three columns wide, so the numbers sit in the same places.
  const column = width / 3;
  const labelSize = numberSize * 0.4;
  return items
    .map((item, i) => {
      const left = x + column * i;
      const label = item.value === 1 ? item.one : `${item.one}s`;
      const number = fitText(
        String(item.value),
        column - labelSize,
        numberSize,
        numberSize * 0.6,
        { bold: true },
      );
      return [
        textEl(left, y, number.text, number.size, p.text, { bold: true }),
        `<circle cx="${n(left + labelSize * 0.35)}" cy="${n(y + labelSize * 1.1)}" r="${n(labelSize * 0.32)}" fill="${item.color}"/>`,
        textEl(
          left + labelSize * 0.95,
          y + labelSize * 1.45,
          label,
          labelSize,
          p.muted,
        ),
      ].join('');
    })
    .join('');
};

export interface CardOptions {
  format: CardFormat;
  theme: ShareTheme;
  /** Shown on the card, e.g. "blipfer.web.app". */
  siteLabel: string;
}

export const renderCardSvg = (
  snapshot: ShareSnapshot,
  { format, theme, siteLabel }: CardOptions,
): string => {
  const { width: W, height: H } = CARD_SIZES[format];
  const p = PALETTES[theme];
  const [first, second] = headline(snapshot);
  const out: string[] = [];
  let radar: { cx: number; cy: number; r: number };

  if (format === 'link' || format === 'landscape') {
    // Text on the left, the radar on the right.
    const u = H / 630;
    const pad = 52 * u;
    const r = (H - pad * 1.1) / 2 / RADAR_REACH;
    radar = { cx: W - pad * 0.7 - r * RADAR_REACH, cy: H / 2, r };
    const x = pad;
    const maxWidth = radar.cx - r * RADAR_REACH - x - 28 * u;

    const kickerSize = 19 * u;
    const kickerSpacing = kickerSize * 0.14;
    const top = fitText(
      kicker(snapshot).toUpperCase(),
      maxWidth,
      kickerSize,
      kickerSize * 0.7,
      {
        bold: true,
        spacing: kickerSpacing,
      },
    );
    const line1 = fitText(first, maxWidth, 54 * u, 30 * u, { bold: true });
    const line2 = fitText(second, maxWidth, 54 * u, 30 * u, { bold: true });
    const size = Math.min(line1.size, line2.size);

    const numberSize = 46 * u;
    const brandSize = 20 * u;
    const brandY = H - pad;
    const statsY = brandY - 40 * u - numberSize * 0.4 * 1.45;

    // The headline block, centered between the top and the stats.
    const blockHeight = top.size + 22 * u + size * 2.15;
    const available = statsY - numberSize - pad - 24 * u;
    const blockTop = pad + Math.max(0, (available - blockHeight) / 2);
    const kickerY = blockTop + top.size;
    const line1Y = kickerY + 22 * u + size * 0.95;
    const line2Y = line1Y + size * 1.16;

    out.push(
      textEl(x, kickerY, top.text, top.size, p.accent, {
        bold: true,
        spacing: kickerSpacing,
      }),
      textEl(x, line1Y, line1.text, size, p.text, { bold: true }),
      textEl(x, line2Y, line2.text, size, p.accent, { bold: true }),
      statsSvg(snapshot, p, x, statsY, maxWidth, numberSize),
      brandMark(x, brandY, brandSize * 1.2, p),
      textEl(x + brandSize * 1.65, brandY, siteLabel, brandSize, p.muted, {
        bold: true,
      }),
    );
  } else {
    // Headline on top, the radar in the middle, the numbers below.
    const u = W / 1080;
    const pad = 72 * u;
    const x = pad;
    const maxWidth = W - pad * 2;

    const brandSize = 26 * u;
    const brandWidth =
      brandSize * 1.65 + textWidth(siteLabel, brandSize, { bold: true });
    const kickerSize = 28 * u;
    const kickerSpacing = kickerSize * 0.14;
    const top = fitText(
      kicker(snapshot).toUpperCase(),
      maxWidth - brandWidth - 24 * u,
      kickerSize,
      kickerSize * 0.7,
      { bold: true, spacing: kickerSpacing },
    );
    const line1 = fitText(first, maxWidth, 68 * u, 40 * u, { bold: true });
    const line2 = fitText(second, maxWidth, 68 * u, 40 * u, { bold: true });
    const size = Math.min(line1.size, line2.size);

    const kickerY = pad + kickerSize;
    const line1Y = kickerY + 30 * u + size * 0.95;
    const line2Y = line1Y + size * 1.14;

    const numberSize = 58 * u;
    const statsY = H - pad - numberSize * 0.4 * 1.45;
    const statsTop = statsY - numberSize * 0.75;

    const areaTop = line2Y + 24 * u;
    const areaBottom = statsTop - 20 * u;
    const r = Math.min(maxWidth, areaBottom - areaTop) / 2 / RADAR_REACH;
    radar = { cx: W / 2, cy: (areaTop + areaBottom) / 2, r };

    out.push(
      textEl(x, kickerY, top.text, top.size, p.accent, {
        bold: true,
        spacing: kickerSpacing,
      }),
      brandMark(W - pad - brandWidth, kickerY, brandSize * 1.2, p),
      textEl(W - pad, kickerY, siteLabel, brandSize, p.muted, {
        bold: true,
        anchor: 'end',
      }),
      textEl(x, line1Y, line1.text, size, p.text, { bold: true }),
      textEl(x, line2Y, line2.text, size, p.accent, { bold: true }),
      statsSvg(snapshot, p, x, statsY, maxWidth, numberSize),
    );
  }

  const glow = [
    `<defs><radialGradient id="bg-glow" cx="50%" cy="50%" r="50%">`,
    `<stop offset="0%" stop-color="${p.glow}"/><stop offset="100%" stop-color="${p.glow}" stop-opacity="0"/>`,
    `</radialGradient></defs>`,
    `<rect width="${W}" height="${H}" fill="${p.bg}"/>`,
    `<circle cx="${n(radar.cx)}" cy="${n(radar.cy)}" r="${n(radar.r * 1.9)}" fill="url(#bg-glow)"/>`,
  ].join('');

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`,
    glow,
    radarSvg(snapshot, p, radar.cx, radar.cy, radar.r, 'radar'),
    ...out,
    `</svg>`,
  ].join('');
};
