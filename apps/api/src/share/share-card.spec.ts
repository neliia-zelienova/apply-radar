import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  CARD_FORMATS,
  CARD_SIZES,
  escapeXml,
  fitText,
  layoutUnits,
  MAX_LAID_OUT,
  renderCardSvg,
  textWidth,
} from './share-card';
import { FONT_FILES, ShareRenderer } from './share-renderer.service';
import {
  parseSnapshot,
  type ShareSnapshot,
  type ShareStatus,
} from './share-snapshot';

const snapshot = (over: Partial<ShareSnapshot> = {}): ShareSnapshot => ({
  v: 1,
  theme: 'light',
  asOf: '2026-12-28T12:00:00.000Z',
  days: 63,
  ended: false,
  outcome: null,
  applications: 3,
  interviews: 1,
  offers: 0,
  blips: [
    { s: 'PENDING', d: 1 },
    { s: 'INTERVIEW', d: 9 },
    { s: 'REJECTED', d: 40 },
  ],
  displayName: null,
  offerCompany: null,
  ...over,
});

/** Width and height from a PNG's IHDR chunk. */
const pngSize = (png: Buffer) => ({
  width: png.readUInt32BE(16),
  height: png.readUInt32BE(20),
});

describe('renderCardSvg', () => {
  it('escapes what the user typed', () => {
    const svg = renderCardSvg(
      snapshot({ displayName: '<script>&"x"', offerCompany: null }),
      { format: 'square', theme: 'light', siteLabel: 'blipfer.web.app' },
    );
    expect(svg).not.toContain('<script>');
    expect(svg).toContain('&lt;SCRIPT&gt;&amp;&quot;X&quot;');
    expect(escapeXml(`a<b>&'"`)).toBe('a&lt;b&gt;&amp;&apos;&quot;');
  });

  it('draws one dot per blip, and the same SVG every time', () => {
    const options = { format: 'link', theme: 'dark', siteLabel: 'x' } as const;
    const svg = renderCardSvg(snapshot(), options);
    expect(svg).toBe(renderCardSvg(snapshot(), options));
    expect(svg).toContain('width="1200" height="630"');
    // A glow per blip (three, far apart), plus the center's.
    expect(svg.match(/filter="url\(#radar-glow\)"/g)).toHaveLength(4);
  });

  it('shows offers only once there is one', () => {
    const options = {
      format: 'square',
      theme: 'light',
      siteLabel: 'x',
    } as const;
    expect(renderCardSvg(snapshot(), options)).not.toContain('>offers<');
    expect(renderCardSvg(snapshot({ offers: 2 }), options)).toContain(
      '>offers<',
    );
  });
});

describe('large searches', () => {
  const STATUSES: ShareStatus[] = [
    'PENDING',
    'INTERVIEW',
    'OFFERED',
    'REJECTED',
  ];
  const items = (count: number) =>
    Array.from({ length: count }, (_, i) => ({
      id: `b${i}`,
      status: STATUSES[i % 4],
      daysAgo: (i * 7) % 130,
    }));

  it('lays out small searches one blip at a time', () => {
    const units = layoutUnits(items(MAX_LAID_OUT));
    expect(units).toHaveLength(MAX_LAID_OUT);
    expect(units.every((u) => u.count === 1)).toBe(true);
  });

  it('merges blips of the same stage and age beyond that, counting them all', () => {
    for (const count of [MAX_LAID_OUT + 1, 1000, 5000]) {
      const units = layoutUnits(items(count));
      expect(units.length).toBeLessThanOrEqual(MAX_LAID_OUT);
      expect(units.reduce((sum, u) => sum + u.count, 0)).toBe(count);
    }
  });

  it('draws thousands of applications quickly', () => {
    const blips = items(3000).map((item) => ({
      s: item.status,
      d: item.daysAgo,
    }));
    const started = Date.now();
    renderCardSvg(snapshot({ blips, applications: 3000 }), {
      format: 'link',
      theme: 'light',
      siteLabel: 'x',
    });
    // Was over 30 s before merging; now tens of milliseconds.
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

describe('fitText', () => {
  it('shrinks long text, then cuts it', () => {
    expect(fitText('Short', 500, 50, 30)).toEqual({ text: 'Short', size: 50 });
    const shrunk = fitText('A somewhat longer headline', 500, 50, 20);
    expect(shrunk.text).toBe('A somewhat longer headline');
    expect(shrunk.size).toBeLessThan(50);
    const cut = fitText('W'.repeat(80), 300, 50, 30);
    expect(cut.size).toBe(30);
    expect(cut.text.endsWith('…')).toBe(true);
    expect(textWidth(cut.text, 30)).toBeLessThanOrEqual(300);
  });
});

describe('ShareRenderer', () => {
  it('ships its fonts', () => {
    for (const file of FONT_FILES) expect(existsSync(file)).toBe(true);
  });

  it.each(CARD_FORMATS)('renders a %s PNG of the right size', (format) => {
    const png = new ShareRenderer().png(snapshot({ offers: 1 }), {
      format,
      theme: 'dark',
      siteLabel: 'blipfer.web.app',
    });
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    expect(pngSize(png)).toEqual(CARD_SIZES[format]);
  });

  it("draws a stored name that had characters XML can't hold", () => {
    const stored = parseSnapshot({
      ...snapshot(),
      displayName: 'Alex\uffff\ud800',
    });
    const png = new ShareRenderer().png(stored!, {
      format: 'link',
      theme: 'light',
      siteLabel: 'x',
    });
    expect(png.subarray(1, 4).toString()).toBe('PNG');
  });

  it('runs beforeRender only when drawing, and never remembers a failure', () => {
    const renderer = new ShareRenderer();
    const options = { format: 'link', theme: 'light', siteLabel: 'x' } as const;
    let drawn = 0;
    renderer.cachedPng('k', snapshot(), options, () => drawn++);
    renderer.cachedPng('k', snapshot(), options, () => drawn++);
    expect(drawn).toBe(1);
    const refuse = () => {
      throw new Error('limit');
    };
    expect(() => renderer.cachedPng('k2', snapshot(), options, refuse)).toThrow(
      'limit',
    );
    expect(renderer.cachedPng('k2', snapshot(), options)).toBeInstanceOf(
      Buffer,
    );
  });

  it('caches by key', () => {
    const renderer = new ShareRenderer();
    const options = { format: 'link', theme: 'light', siteLabel: 'x' } as const;
    const first = renderer.cachedPng('code', snapshot(), options);
    expect(
      renderer.cachedPng('code', snapshot({ applications: 99 }), options),
    ).toBe(first);
  });
});
