// UX-2 (B-72 / B-73) and the rest of B-75: grid keyboard moves, the shared hand grid, the Nash ramp, grade badges,
// share image and icons.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { GradeBadge } from '../src/components/GradeBadge';
import { RangeGrid } from '../src/components/RangeGrid';
import { GRADE_LABELS, GRADES } from '../src/lib/drill';
import { gridMove } from '../src/lib/gridNav';
import { emptyRange, HAND_BY_LABEL } from '../src/lib/hands';
import { CHART_BINS } from '../src/lib/nashChart';

const ROOT = join(__dirname, '..');
const at = (l: string) => HAND_BY_LABEL.get(l)!.index;
const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

describe('B-72: gridMove', () => {
  it('arrows move one hand', () => {
    expect(gridMove(at('KK'), 'ArrowRight')).toBe(at('KQs'));
    expect(gridMove(at('KK'), 'ArrowLeft')).toBe(at('AKo'));
    expect(gridMove(at('KK'), 'ArrowUp')).toBe(at('AKs'));
    expect(gridMove(at('KK'), 'ArrowDown')).toBe(at('KQo'));
  });
  it('stays inside the grid at every edge (no wrap)', () => {
    expect(gridMove(at('A2s'), 'ArrowRight')).toBe(at('A2s'));
    expect(gridMove(at('AKo'), 'ArrowLeft')).toBe(at('AKo'));
    expect(gridMove(at('AA'), 'ArrowUp')).toBe(at('AA'));
    expect(gridMove(at('22'), 'ArrowDown')).toBe(at('22'));
  });
  it('Home / End: row ends; with Ctrl: AA / 22', () => {
    expect(gridMove(at('KK'), 'Home')).toBe(at('AKo'));
    expect(gridMove(at('KK'), 'End')).toBe(at('K2s'));
    expect(gridMove(at('KK'), 'Home', true)).toBe(at('AA'));
    expect(gridMove(at('KK'), 'End', true)).toBe(at('22'));
  });
  it('leaves every other key alone (drill shortcuts, browser Ctrl + arrows)', () => {
    for (const k of ['Enter', ' ', 's', 'f', 'Tab', 'Escape']) expect(gridMove(5, k)).toBeNull();
    expect(gridMove(5, 'ArrowDown', true)).toBeNull();
  });
});

describe('B-72 / B-73: one hand grid', () => {
  const html = (props = {}) => renderToStaticMarkup(createElement(RangeGrid, { range: emptyRange(), label: 'Range thử', ...props }));
  it('169 cells in 13 rows, one tab stop on AA, named grid', () => {
    const h = html();
    expect(h.match(/role="gridcell"/g)).toHaveLength(169);
    expect(h.match(/role="row"/g)).toHaveLength(13);
    expect(h.match(/tabindex="0"/g)).toHaveLength(1);
    expect(h).toContain('aria-label="Range thử"');
  });
  it('the tab stop starts on the highlighted hand', () => {
    expect(html({ highlight: at('QQ'), action: 'shove' })).toMatch(new RegExp(`data-h="${at('QQ')}" tabindex="0"`));
  });
  it('read-only unless painted', () => {
    expect(html()).toContain('aria-readonly="true"');
    expect(html({ onPaint: () => {} })).toContain('aria-readonly="false"');
  });
  it('no component renders its own 13×13 grid', () => {
    const dir = join(ROOT, 'src/components');
    const own = readdirSync(dir).filter((f) => f.endsWith('.tsx') && /className="grid[ "]/.test(readFileSync(join(dir, f), 'utf8')));
    expect(own).toEqual(['GridPlaceholder.tsx']);
  });
});

describe('B-73: Nash chart ramp', () => {
  it('gets darker at every step', () => {
    const l = CHART_BINS.map((b) => lum(b.color));
    for (let i = 1; i < l.length; i++) expect(l[i]).toBeLessThan(l[i - 1] / 1.2);
  });
  it('cell text ≥ 4.5:1 on every bin', () => {
    for (const b of CHART_BINS) expect(ratio(b.color, b.ink ? '#0f1419' : '#ffffff'), b.label).toBeGreaterThanOrEqual(4.5);
  });
});

describe('B-75: grades, share image, icons, emails', () => {
  it('every grade has its own shape next to its name', () => {
    const shapes = GRADES.map((grade) => {
      const h = renderToStaticMarkup(createElement(GradeBadge, { grade }));
      expect(h).toContain(GRADE_LABELS[grade]);
      return h.match(/ d="([^"]+)"/)![1];
    });
    expect(new Set(shapes).size).toBe(GRADES.length);
  });
  it('og:image is an absolute URL to a 1200×630 PNG in public/', () => {
    const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
    expect(html).toMatch(/property="og:image" content="https:\/\/[^"]+\/og\.png"/);
    const png = readFileSync(join(ROOT, 'public/og.png'));
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
  });
  it('the manifest icons exist', () => {
    const m = JSON.parse(readFileSync(join(ROOT, 'public/site.webmanifest'), 'utf8')) as { icons: { src: string }[] };
    for (const i of m.icons) expect(existsSync(join(ROOT, 'public', i.src)), i.src).toBe(true);
  });
  it('the login emails carry the confirmation link', () => {
    for (const f of ['magic-link', 'confirm-signup']) expect(readFileSync(join(ROOT, `supabase/templates/${f}.html`), 'utf8')).toContain('href="{{ .ConfirmationURL }}"');
  });
});

describe('RD-1: figures on one width', () => {
  it('the figures font comes first in the body font and covers the digits', () => {
    const css = readFileSync(join(ROOT, 'src/styles.css'), 'utf8');
    expect(css).toMatch(/body \{[^}]*font: 15px\/1\.5 'Inlay Figures', 'Be Vietnam Pro'/);
    for (const w of [400, 600]) {
      expect(css).toMatch(new RegExp(`'Inlay Figures'; font-weight: ${w};[^}]*inlay-figures-${w}\\.woff2[^}]*U\\+30-39`));
      expect(existsSync(join(ROOT, `src/fonts/inlay-figures-${w}.woff2`))).toBe(true);
    }
  });
});
