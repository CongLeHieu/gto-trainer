// FIX-3 (B-71 copy pass): one Vietnamese name per spot type / button across Trainer, Study and Push/Fold.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DrillRecord, NODE_LABELS } from '../src/lib/drill';
import { situationText } from '../src/lib/drillReport';
import { levelDesc } from '../src/lib/drillLevel';
import { nodeTitle } from '../src/lib/preflopStudy';
import { workerErrorMessage } from '../src/lib/workerError';

const ROOT = join(__dirname, '..');

describe('FIX-3: glossary terms', () => {
  it('drill node labels are the glossary spot names', () => {
    expect(NODE_LABELS).toEqual({ open: 'Open shove (được fold tới)', call: 'Gặp shove (call / fold)' });
  });

  it('worker errors name the "Giải" button by default', () => {
    expect(workerErrorMessage('boom')).toBe('Lỗi khi giải: boom. Bấm "Giải".');
  });

  it('a preflop facing-shove title reads "{hero} vs {opener} shove — {S}bb — chipEV"', () => {
    const labels = ['UTG', 'UTG1', 'MP', 'LJ', 'HJ', 'BTN', 'SB', 'BB'];
    const title = nodeTitle({ node: { kind: 'vsJam', hero: 7, opener: 5 }, labels, stackBb: 25, openSize: NaN });
    expect(title).toBe('BB vs BTN shove — 25bb — chipEV');
  });

  it('session report situation: a call record without a well-formed spot reads "Gặp shove" (QA FIX-3 P-2 / R-1)', () => {
    const call = { node: 'call', action: 'fold', hand: 'AKo' } as DrillRecord;
    const legacy = { ...call, spot: { n: 8, hero: 7, opener: 5 } } as unknown as DrillRecord; // no stacks (legacy / corrupt row)
    const ok = { ...call, spot: { n: 8, hero: 7, opener: 5, stacks: [10, 10, 10, 10, 10, 10, 10, 10] } } as unknown as DrillRecord;
    expect(situationText(legacy)).toBe('Gặp shove');
    expect(situationText(ok)).toBe('Call vs BTN shove');
    expect(situationText({ ...call, node: 'open' } as DrillRecord)).toBe('Open shove');
  });

  it('level 2 with both node types names both spots', () => {
    expect(levelDesc(2, ['open', 'call'])).toBe('bubble (ICM), tay sát ngưỡng, cả open shove và gặp shove');
  });
});

describe('FIX-3: no old copy left in the UI sources', () => {
  const list = (d: string, ext: string) => readdirSync(join(ROOT, d)).filter((f) => f.endsWith(ext)).map((f) => join(ROOT, d, f));
  // src/lib feeds rendered text too (QA FIX-3 R-1); 'Solve' is checked in components only (lib identifiers like coldSolve).
  const ui = [...list('src/components', '.tsx'), join(ROOT, 'src/App.tsx')];
  const all = [...ui, ...list('src/lib', '.ts')];
  const banned: [string, string[]][] = [
    ['>Solve<', ui], ["'Solve'", ui], ['8–9 người', ui], ['pf-approx', ui],
    ['Facing shove', all], ['Call vs shove', all], ['Gặp open all-in', all], ['tất tay', all],
  ];

  it.each(banned)('no %s', (s, files) => {
    expect(files.filter((f) => readFileSync(f, 'utf8').includes(s))).toEqual([]);
  });
});
