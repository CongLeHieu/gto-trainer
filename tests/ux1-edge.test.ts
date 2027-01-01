// UX-1 tester edge cases (round UX-1): B-9 Vietnamese errors on malformed input (incl. a small fuzz), the B-54 / B-55
// token contrast ratios computed from src/styles.css, CSS guards for the B-43 merge rules (.cell rules, coarse-pointer
// media), the "no hex literal in components" UI rule, drillStageNote invariants (B-56) and the 0-decision stats line (B-52).
import { DOWN, UP } from '../src/components/display';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { parseCard, parseCards } from '../src/lib/cards';
import { calcEquity } from '../src/lib/equity';
import { parseRange } from '../src/lib/hands';
import { drillStageNote, drillStageOf, drillStats, DRILL_STAGES } from '../src/lib/drill';
import { STAGES } from '../src/lib/tournament';
import { StatsLine } from '../src/components/DrillStatsLine';

const ROOT = join(__dirname, '..');
const css = readFileSync(join(ROOT, 'src/styles.css'), 'utf8');

/** English phrases the old messages used; none may leak into a user-facing error any more. */
const ENGLISH = /\b(Invalid|Cannot|Could not|Bad|Unknown|Write high|Duplicate|Each player|expected|undefined|properties)\b/;
const VIET = /^(Lá bài không hợp lệ: |Lá bài bị trùng: |Tần suất không hợp lệ trong |Không biết tay: |Hạng bài không hợp lệ trong |Viết lá cao trước: |Range không hợp lệ: |Không đọc được: |Mỗi người chơi cần bài|Không chia được bài)/;
const msg = (f: () => unknown): string => { try { f(); } catch (e) { return (e as Error).message; } return ''; };

describe('B-9 edge: parseCard / parseCards', () => {
  it.each(['A', '', 'Z'])('parseCard(%j) throws a Vietnamese error (not a TypeError)', (s) => {
    let err: unknown;
    try { parseCard(s); } catch (e) { err = e; }
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(TypeError);
    expect((err as Error).message).toMatch(/^Lá bài không hợp lệ: /);
  });
  it('odd length keeps the whole input as the token', () => expect(msg(() => parseCards('Ah7d2'))).toBe('Lá bài không hợp lệ: Ah7d2'));
  it('a bad card in a list names that card', () => expect(msg(() => parseCards('Ah Xx 2c'))).toBe('Lá bài không hợp lệ: Xx'));
  it('suit symbols are rejected in Vietnamese and keep the token', () => expect(msg(() => parseCards('A♠K♥'))).toBe('Lá bài không hợp lệ: A♠'));
  it('case-insensitive duplicate (As / AS) → "Lá bài bị trùng: As"', () => expect(msg(() => parseCards('As,AS'))).toBe('Lá bài bị trùng: As'));
  it('separators only → no cards, no error', () => expect(parseCards(' , ,')).toEqual([]));
});

describe('B-9 edge: parseRange', () => {
  const cases: [string, string][] = [
    ['AA:', 'Tần suất không hợp lệ trong AA: (cần 0..1 hoặc 0%..100%)'],
    ['AA:-0.1', 'Tần suất không hợp lệ trong AA:-0.1 (cần 0..1 hoặc 0%..100%)'],
    ['AA:101%', 'Tần suất không hợp lệ trong AA:101% (cần 0..1 hoặc 0%..100%)'],
    ['AA:50%%', 'Tần suất không hợp lệ trong AA:50%% (cần 0..1 hoặc 0%..100%)'],
    ['AA:0.5:1', 'Tần suất không hợp lệ trong AA:0.5:1 (cần 0..1 hoặc 0%..100%)'],
    ['kAs', 'Viết lá cao trước: kAs'],
    ['KA', 'Viết lá cao trước: KA'],
    ['AKs-KJs', 'Range không hợp lệ: AKs-KJs'],
    ['AKs-AQo', 'Không đọc được: AKs-AQo'],
    ['AKx', 'Không đọc được: AKx'],
    ['A', 'Không đọc được: A'],
    ['22+-', 'Không đọc được: 22+-'],
  ];
  it.each(cases)('%j → %j', (input, want) => expect(msg(() => parseRange(input))).toBe(want));
  it('the token keeps the user casing and spacing is normalised first ("aa : 2" → "aa:2")', () => {
    expect(msg(() => parseRange('qq+, aa : 2'))).toBe('Tần suất không hợp lệ trong aa:2 (cần 0..1 hoặc 0%..100%)');
  });
  it('the first bad token is reported, not a later one', () => expect(msg(() => parseRange('QQ+, foo, bar'))).toBe('Không đọc được: foo'));
  it('empty / separator-only text is an empty range, not an error', () => {
    expect(parseRange('').every((f) => f === 0)).toBe(true);
    expect(parseRange(' ,;, ').every((f) => f === 0)).toBe(true);
  });
  it('fuzz: 3000 random short tokens never throw an English message or a non-Error', () => {
    const alpha = 'AKQJT98765432soSOxX+-:%.,0159 ♠';
    let seed = 12345;
    const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    const bad: string[] = [];
    for (let i = 0; i < 3000; i++) {
      const len = 1 + Math.floor(rnd() * 8);
      let s = '';
      for (let k = 0; k < len; k++) s += alpha[Math.floor(rnd() * alpha.length)];
      for (const f of [() => parseRange(s), () => parseCards(s)]) {
        try { f(); } catch (e) {
          const m = (e as Error).message;
          if (!(e instanceof Error) || e instanceof TypeError || ENGLISH.test(m) || !VIET.test(m)) bad.push(`${JSON.stringify(s)} → ${m}`);
        }
      }
    }
    expect(bad.slice(0, 10)).toEqual([]);
  });
});

describe('B-9 edge: calcEquity errors', () => {
  const c = (s: string) => parseCards(s) as [number, number];
  it('hole cards on the board → "Không chia được bài"', () => {
    expect(msg(() => calcEquity([{ cards: c('AsKs') }, { range: parseRange('QQ+') }], parseCards('As7c2d'), [], 200, 1))).toMatch(/^Không chia được bài: /);
  });
  it('two players with the same exact card → "Không chia được bài"', () => {
    expect(msg(() => calcEquity([{ cards: c('AsKs') }, { cards: c('AsQd') }], [], [], 200, 1))).toMatch(/^Không chia được bài: /);
  });
  it('a range emptied by card removal (AA vs a board with three aces) → "Không chia được bài"', () => {
    expect(msg(() => calcEquity([{ cards: c('KsKd') }, { range: parseRange('AA') }], parseCards('AsAhAd'), [], 200, 1))).toMatch(/^Không chia được bài: /);
  });
  it('an all-zero range → "Mỗi người chơi cần bài hoặc một range không rỗng"', () => {
    expect(msg(() => calcEquity([{ cards: c('AsKs') }, { range: parseRange('AA:0') }], [], [], 200, 1))).toBe('Mỗi người chơi cần bài hoặc một range không rỗng');
  });
  it('full board, exact cards: still deals (no error) and equities sum to 1', () => {
    const r = calcEquity([{ cards: c('AsKs') }, { cards: c('QhQd') }], parseCards('2c7d9hTsJc'), [], 50, 1);
    expect(r.equity[0] + r.equity[1]).toBeCloseTo(1, 9);
  });
});

// ---------------------------------------------------------------- B-54 / B-55 contrast, computed from the CSS
const hex = (name: string): number[] => {
  const v = css.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`))?.[1];
  if (!v) throw new Error(`token --${name} missing`);
  return [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16));
};
const lum = (c: number[]) => {
  const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
};
const ratio = (a: number[], b: number[]) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const over = (top: number[], alpha: number, bot: number[]) => top.map((v, i) => v * alpha + bot[i] * (1 - alpha));

describe('B-54 / B-55 edge: contrast of the tokens as defined in src/styles.css', () => {
  const panel = hex('panel'), cell = hex('cell'), bg = hex('bg');
  it('--bad-text ≥ 5.1 on panel and cell (text)', () => {
    expect(ratio(hex('bad-text'), panel)).toBeGreaterThanOrEqual(5.1);
    expect(ratio(hex('bad-text'), cell)).toBeGreaterThanOrEqual(5.1);
  });
  it('--good and --warn ≥ 4.5 on panel and cell (grade chips)', () => {
    for (const t of ['good', 'warn']) for (const s of [panel, cell]) expect(ratio(hex(t), s), t).toBeGreaterThanOrEqual(4.5);
  });
  it('--link ≥ 4.5 on panel and cell', () => {
    expect(ratio(hex('link'), panel)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(hex('link'), cell)).toBeGreaterThanOrEqual(4.5);
  });
  it('--border-input ≥ 3 on panel and bg; --focus ≥ 3 on panel; --bad outline ≥ 3 on panel (non-text)', () => {
    expect(ratio(hex('border-input'), panel)).toBeGreaterThanOrEqual(3);
    expect(ratio(hex('border-input'), bg)).toBeGreaterThanOrEqual(3);
    expect(ratio(hex('focus'), panel)).toBeGreaterThanOrEqual(3);
    expect(ratio(hex('bad'), panel)).toBeGreaterThanOrEqual(3);
  });
  it('--on-fill text ≥ 4.5 on --act-allin / --act-call / --act-raise (drill buttons)', () => {
    for (const a of ['act-allin', 'act-call', 'act-raise']) expect(ratio(hex('on-fill'), hex(a)), a).toBeGreaterThanOrEqual(4.5);
  });
  it('the action names as text (--act-*-ink) ≥ 4.5 on panel, cell and tint (.dr-seat .dr-act)', () => {
    for (const a of ['act-allin-ink', 'act-call-ink', 'act-raise-ink']) for (const s of [panel, cell, hex('tint')]) expect(ratio(hex(a), s), a).toBeGreaterThanOrEqual(4.5);
  });
  it('--text, --muted and --brand ≥ 4.5 on every surface; the main button ≥ 4.5', () => {
    for (const t of ['text', 'muted', 'brand']) for (const s of ['bg', 'panel', 'cell', 'tint']) expect(ratio(hex(t), hex(s)), `${t} on ${s}`).toBeGreaterThanOrEqual(4.5);
    expect(ratio(hex('on-accent'), hex('brand'))).toBeGreaterThanOrEqual(4.5);
  });
  it('hand labels: --on-fill on every action fill (at the .85 fill opacity), the empty cell and the diff colours ≥ 4.5', () => {
    expect(css).toMatch(/\.on-fill-label \{ color: var\(--on-fill\); \}/);
    expect(readFileSync(join(ROOT, 'src/components/RangeGrid.tsx'), 'utf8')).toContain('className="cell-label on-fill-label"');
    for (const a of ['act-allin', 'act-call', 'act-raise', 'act-fold']) {
      expect(ratio(hex('on-fill'), hex(a)), a).toBeGreaterThanOrEqual(4.5);
      expect(ratio(hex('on-fill'), over(hex(a), 0.85, cell)), a).toBeGreaterThanOrEqual(4.5);
    }
    for (const c of [cell, UP.split(',').map(Number), DOWN.split(',').map(Number)]) expect(ratio(hex('on-fill'), c)).toBeGreaterThanOrEqual(4.5);
  });
  it('no action button of the drills carries an action colour', () => {
    expect(css).not.toMatch(/\.(dr-play|dr-act-fold|pfd)[^{]*\{[^}]*var\(--act-/);
  });
});

// ---------------------------------------------------------------- CSS guards (B-43 merge rules, B-53 media)
describe('UX-1 edge: CSS guards', () => {
  it('rules on the shared .cell class are the base rules plus the shared grid modes (B-73: one HandGrid)', () => {
    const sels = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(^|\})\s*([^{}@]+)\{/g)].map((m) => m[2].trim()).flatMap((s) => s.split(',').map((x) => x.trim()))
      .filter((s) => /(^|[\s>+~(])\.cell\b/.test(s));
    expect(new Set(sels)).toEqual(new Set([
      '.cell', '.grid.paintable .cell', '.grid-act .cell', '.cell .fill', '.grid-act .cell .fill', '.cell span', '.cell.hl', '.cell:focus-visible',
      '.cell.st-dim', '.cell.st-dim.hl', '.cell.picked:not(.hl)',
    ]));
  });
  it('no rule mentions the Preflop grid classes (.pf-cell, .pf-hand, .pf-bars) in src/styles.css', () => {
    expect(css).not.toMatch(/\.pf-(cell|hand|bars)\b/);
  });
  it('.kbd is hidden only inside (hover: none) and (pointer: coarse)', () => {
    const at = css.indexOf('.kbd');
    expect(at).toBeGreaterThan(0);
    expect(css.slice(0, at)).toMatch(/@media \(hover: none\) and \(pointer: coarse\) \{\s*$/);
    expect(css.match(/\.kbd\b/g)).toHaveLength(1);
  });
  it('coarse pointer: drill action buttons ≥ 44px tall and ≥ 88px wide', () => {
    expect(css).toMatch(/@media \(pointer: coarse\) \{\s*\.dr-actions button \{ min-height: 44px; min-width: 88px; \}/);
  });
  it('.dr-spot:focus and .dr-report h3:focus have no outline', () => {
    expect(css).toMatch(/\.dr-report h3:focus, \.dr-spot:focus \{ outline: none; \}/);
  });
});

describe('UX-1 edge: every colour in components comes from a token (no hex literal)', () => {
  it('src/components/*.tsx (PreflopStudy.tsx excluded: B-43)', () => {
    const dir = join(ROOT, 'src/components');
    const bad = readdirSync(dir).filter((f) => f.endsWith('.tsx') && f !== 'PreflopStudy.tsx').flatMap((f) => {
      const src = readFileSync(join(dir, f), 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
      return (src.match(/['"`]#[0-9a-fA-F]{3,8}\b/g) ?? []).map((m) => `${f}: ${m}`);
    });
    expect(bad).toEqual([]);
  });
});

// ---------------------------------------------------------------- B-56 invariants, B-52 0-decision stats
describe('B-56 edge: drillStageNote invariants over every (settings stage, drill stage) pair', () => {
  for (const s of STAGES) for (const d of DRILL_STAGES) {
    it(`${s} × ${d}`, () => {
      const n = drillStageNote(s, d);
      if ((s as string) === d) expect(n).toBeNull();
      else if (d === drillStageOf(s)) expect(n).toEqual('nearest');
      else expect(n).toEqual('override');
    });
  }
});

describe('B-52 edge: StatsLine', () => {
  const text = (html: string) => html.replace(/<[^>]+>/g, '');
  it('0 decisions: dashes, no "100.0/100", no "bb/100", and smoke still parses "Quyết định: 0"', () => {
    const t = text(renderToStaticMarkup(createElement(StatsLine, { s: drillStats([]) })));
    expect(t).toMatch(/Quyết định: 0 · Accuracy: — · EV mất: —/);
    expect(t).not.toMatch(/100\.0\/100|bb\/100/);
    expect(t.match(/Quyết định: (\d+)/)?.[1]).toBe('0');
  });
  it('0 decisions with a buy-in value: no ICM pool line either', () => {
    const t = text(renderToStaticMarkup(createElement(StatsLine, { s: drillStats([]), buyIns: 0 })));
    expect(t).not.toMatch(/ICM:/);
  });
});
