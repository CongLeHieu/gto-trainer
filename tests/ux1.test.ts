// UX-1: drill stage note (B-56), action colour tokens = PF_COLORS (B-55), no deprecated --raise / --call uses (B-55),
// the email field's label (B-54).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { drillStageNote, drillStageOf, DRILL_STAGES } from '../src/lib/drill';
import { STAGES } from '../src/lib/tournament';
import { PF_COLORS } from '../src/components/display';

vi.mock('../src/lib/db', () => ({ supabaseConfigured: true, getSupabase: async () => ({}), authLoadState: { get: () => ({ startup: 'idle', failures: 0 }), subscribe: () => () => {} } }));

const ROOT = join(__dirname, '..');
const css = readFileSync(join(ROOT, 'src/styles.css'), 'utf8');

describe('B-56: drillStageNote', () => {
  const SAME = new Set(['early', 'mid', 'bubble', 'itm', 'finalTable']);
  for (const s of STAGES) {
    it(`${s}: mapped drill stage ${drillStageOf(s)} → ${SAME.has(s) ? 'null' : 'nearest'}`, () => {
      expect(drillStageNote(s, drillStageOf(s))).toEqual(SAME.has(s) ? null : 'nearest');
    });
    it(`${s}: any other drill stage → override`, () => {
      const others = DRILL_STAGES.filter((d) => d !== drillStageOf(s));
      expect(others.length).toBe(4);
      for (const d of others) expect(drillStageNote(s, d)).toEqual('override');
    });
  }
  it('the nearest mapping: nearBubble → bubble, ftBubble → finalTable; mid is its own drill stage (B-59)', () => {
    expect([drillStageOf('mid'), drillStageOf('nearBubble'), drillStageOf('ftBubble')]).toEqual(['mid', 'bubble', 'finalTable']);
  });
});

describe('B-55: action colour tokens', () => {
  const token = (name: string) => css.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`))?.[1];
  it('--act-fold / -call / -raise / -allin equal PF_COLORS (case-insensitive)', () => {
    for (const k of ['fold', 'call', 'raise', 'allin'] as const) expect(token(`act-${k}`)?.toLowerCase(), k).toBe(PF_COLORS[k].toLowerCase());
  });
  it('the Part 1 feedback / chrome tokens are defined with their DESIGN-TOKENS.md values', () => {
    const want: Record<string, string> = {
      'on-fill': '#0f1419', good: '#3fb68b', warn: '#e0b040', bad: '#e5484d', 'bad-text': '#ff6b6b', link: '#5aa6e6', 'border-input': '#857262', focus: '#ffffff',
    };
    for (const [k, v] of Object.entries(want)) expect(token(k)?.toLowerCase(), k).toBe(v);
  });
  it('the deprecated aliases stay defined (until B-73)', () => {
    expect(token('raise')).toBe('#e5484d');
    expect(token('call')).toBe('#3e8ed0');
  });
});

describe('B-75: brand colour', () => {
  const token = (name: string) => css.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`))?.[1];
  it('--brand is the eggshell of the lacquer look and the accent follows it', () => {
    expect(token('brand')?.toLowerCase()).toBe('#ede3cc');
    expect(css).toContain('--accent: var(--brand);');
  });
  it('--brand is none of the four action colours', () => {
    for (const k of ['fold', 'call', 'raise', 'allin'] as const) expect(token('brand')?.toLowerCase(), k).not.toBe(PF_COLORS[k].toLowerCase());
  });
  it('the logo and the favicon are the same mark', () => {
    const fav = readFileSync(join(ROOT, 'public/favicon.svg'), 'utf8');
    const logo = readFileSync(join(ROOT, 'src/components/BrandLogo.tsx'), 'utf8');
    const pts = (t: string) => [...t.matchAll(/points="([^"]+)"/g)].map((m) => m[1]);
    expect(pts(fav).length).toBeGreaterThan(10);
    expect(pts(logo)).toEqual(pts(fav));
  });
});

describe('B-55 lint: no var(--raise) / var(--call) outside the alias definitions', () => {
  it('src/styles.css', () => expect(css.match(/var\(--(raise|call)\)/g)).toBeNull());
  it('src/components/*.tsx (PreflopStudy.tsx excluded: reserved for B-43)', () => {
    const dir = join(ROOT, 'src/components');
    const bad = readdirSync(dir).filter((f) => f.endsWith('.tsx') && f !== 'PreflopStudy.tsx')
      .filter((f) => /var\(--(raise|call)\)/.test(readFileSync(join(dir, f), 'utf8')));
    expect(bad).toEqual([]);
  });
});

describe('B-54: focus ring and the email label', () => {
  it('global zero-specificity :focus-visible ring, grid cells at offset 0', () => {
    expect(css).toContain(':where(button, a, input, select, textarea, summary, [tabindex]):focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }');
    expect(css).toContain('.cell:focus-visible { outline-offset: 0; }');
  });
  it('the sign-in email input has a visually hidden <label> "Email"', async () => {
    const { AuthBox } = await import('../src/components/Auth');
    const html = renderToStaticMarkup(createElement(AuthBox, { user: null }));
    expect(html).toMatch(/<label class="sr-only" for="auth-email">Email<\/label><input id="auth-email" type="email"/);
  });
});
