// QA B-44a tester: edge cases of the batch 2 tree (4-bet to size / 5-bet jam / stack-off) and the grid format 3 decoder
// not covered by tests/b44-*.test.ts. Read-only on src/.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PreflopGame, preflopSizes } from '../../src/lib/preflop';
import { decodeOpener, PF_GRID, preflopGridRef, PreflopGridFile } from '../../src/lib/preflopGrid';
import { PREFLOP_GRID_ID } from '../../src/lib/preflopGridId';
import { missingNodeText, preflopNode } from '../../src/lib/preflopStudy';

const ANTES: PreflopGame['ante'][] = [{ type: 'none', amount: 0 }, { type: 'bb', amount: 1 }, { type: 'classic', amount: 0.125 }];
const TABLES = [2, 6, 7, 8, 9];
const STACKS = [15, 20, 25, 30, 35, 40, 50, 60];
const g = (n: number, stackBb: number, ante: PreflopGame['ante'], openBb = 2): PreflopGame => ({ n, stackBb, ante, openBb });

describe('B-44a tester: sizes', () => {
  it('a 4-bet to size exists only with a 3-bet, is strictly between the 3-bet and the all-in, and never disappears at a deeper stack', () => {
    for (const n of TABLES) for (const ante of ANTES) for (const openBb of [2, 2.5]) for (let k = 0; k <= n - 2; k++) {
      let prev: (number | null)[] | null = null;
      for (const S of STACKS) {
        const sz = preflopSizes(g(n, S, ante, openBb), k);
        for (let j = 0; j < n; j++) {
          const x = sz.threeBet[j], y = sz.fourBet[j];
          if (x === null) expect(y).toBeNull();
          if (y !== null) {
            expect(y).toBeGreaterThan(x!);
            expect(y).toBeLessThan(Math.min(sz.allIn[k], sz.allIn[j]));
            expect(y * 2 % 1).toBe(0); // 0.5bb steps
          }
          if (prev && prev[j] !== null) expect(y, `n${n} ${ante.type} o${openBb} k${k} j${j} ${S}bb`).not.toBeNull();
        }
        prev = sz.fourBet;
      }
    }
  });
});

// Terminal accounting: the tree is generic since B-47, see "chips" in tests/preflop-tree.test.ts.

describe('B-44a tester: grid format 3', () => {
  const dir = new URL(`../../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
  const load = (name: string) => JSON.parse(readFileSync(new URL(`${name}.json`, dir), 'utf8')) as PreflopGridFile;

  it('decoded 40/60bb files carry vs4betRaise / vs5bet exactly where preflopSizes has a 4-bet to size', () => {
    let withNew = 0;
    for (const n of PF_GRID.tables) for (const S of [40, 60]) {
      const game = g(n, S, { type: 'bb', amount: 1 });
      for (let k = 0; k <= n - 2; k++) {
        const ref = preflopGridRef(game, k)!;
        const d = decodeOpener(load(ref.file), ref.kFile);
        const sz = preflopSizes(d.game, ref.kFile);
        for (let j = ref.kFile + 1; j < d.game.n; j++) {
          const has = sz.fourBet[j] !== null;
          expect(d.actions.vs4betRaise[j] !== null, `${ref.file} k${ref.kFile} j${j}`).toBe(has);
          expect(d.actions.vs5bet[j] !== null).toBe(has);
          if (has) {
            withNew++;
            expect(d.actions.vs3bet[j]).toEqual(['fold', 'call', 'raise', 'allin']);
            expect(d.actions.vs4betRaise[j]).toEqual(['fold', 'call', 'allin']);
          } else if (d.actions.vs3bet[j]) expect(d.actions.vs3bet[j]).toEqual(['fold', 'call', 'allin']);
        }
      }
    }
    expect(withNew).toBeGreaterThan(20);
  });

  it('a format 2 file (previous grid) is rejected, not misread', () => {
    const f = load('pf-bb1-hu-o2-s60');
    expect(() => decodeOpener({ ...f, format: 2 }, 0)).toThrow(/format/);
  });
});

describe('B-44a tester: Study texts', () => {
  it('missing 4-bet-shove node (hero = 3-bettor without a small 3-bet) names the hero as the one without a 3-bet', () => {
    // T-2 fixed (fixer B-44a): the text addresses the hero as "bạn (BB)" and points to his own all-in on "Gặp open raise".
    const node = preflopNode(2, { kind: 'vs4betJam', heroFromBb: 0, openerFromBb: null }, 1);
    expect(node.hero).toBe(1);
    const t = missingNodeText({ kind: 'vs4betJam', stackBb: 15, hero: 'BB', villain: 'BTN', threeBet: false });
    expect(t.text).toMatch(/^Ở 15bb bạn \(BB\) không có 3-bet nhỏ .* khi gặp open raise\./);
    expect(t.target).toBe('vsRaise');
  });
});
