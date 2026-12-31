// CLR-1 verify (tester): B-94 after the fix. The EV table shows each action with fmtEvBb (2 decimals); a gap under
// TOP_NOTE_BB can still print two different numbers (+0.33bb / +0.34bb) while the verdict names the lower one best
// and gives no note. These tests check what the player reads, not the raw EVs.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { actionLabels, dealable, nodesOfKind, pfdEven, pfdTopNote, PFD_KINDS, scorePreflop, TOP_NOTE_BB, usableReport } from '../src/lib/drillPreflop';
import { decodeOpener, evaluateDecoded } from '../src/lib/preflopGrid';
import { PREFLOP_GRID_ID } from '../src/lib/preflopGridId';
import { fmtEvBb, preflopEquities } from '../src/lib/preflopStudy';
import { m } from './helpers';

const labels = ['Fold', 'Call', 'All-in 50bb'];
const actions = ['fold', 'call', 'allin'] as const;
const rep = (ev: number[], best: number) => ({ evVsFold: ev.map((e) => [e]), freq: [[1], [0.55], [0.45]], best: [best] });
const shown = (x: number) => +fmtEvBb(x).replace('bb', '').replace('−', '-');

describe('B-94 verify: verdict vs the EV table as displayed', () => {
  it('gap 0.0035 that displays as +0.33 / +0.34: the verdict naming Call best carries a note', () => {
    const ev = [0, 0.334, 0.3375];
    expect(ev[2] - ev[1]).toBeLessThan(TOP_NOTE_BB);
    expect(shown(ev[2])).toBeGreaterThan(shown(ev[1])); // the table shows All-in above Call
    const s = scorePreflop(rep(ev, 1), 0, 0);
    expect(pfdTopNote(s, labels, [...actions])).not.toBe('');
  });
  it('choosing the all-in in that case is graded as best (no "EV mất" for the action the table shows highest)', () => {
    const s = scorePreflop(rep([0, 0.334, 0.3375], 1), 0, 2);
    expect(s.lossBb).toBe(0);
    expect(pfdEven(s)).toBe(true);
  });
  it('a gap 0.006 that displays equal (+0.34 / +0.34) still gets a note no larger than 0.01bb', () => {
    const s = scorePreflop(rep([0, 0.3351, 0.3411], 1), 0, 0);
    expect(pfdTopNote(s, labels, [...actions])).toContain('0.01bb');
  });

  it('shipped grid 15/25/40/60bb: whenever the table shows another action above the named best, the verdict has a note', () => {
    const dir = new URL(`../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
    const bad: string[] = [];
    let checked = 0;
    for (const stack of [15, 25, 40, 60]) {
      let file;
      try { file = JSON.parse(readFileSync(new URL(`pf-bb1-ring-o2-s${stack}.json`, dir), 'utf8')); } catch { continue; }
      for (const o of file.openers) {
        const res = evaluateDecoded(m, decodeOpener(file, o.k, undefined, o.limp));
        const eqs = preflopEquities(m, res);
        for (const [kind] of PFD_KINDS) for (const node of nodesOfKind(res.n, kind).filter((x) => x.opener === res.k)) {
          const u = usableReport(res, node, eqs);
          if (!u) continue;
          const r = u.r, lb = actionLabels(r);
          for (let h = 0; h < 169; h++) {
            if (!dealable(r, h)) continue;
            const ev = r.evVsFold.map((e) => e[h]);
            const best = r.best[h];
            const maxShown = Math.max(...ev.map(shown));
            if (!(shown(ev[best]) < maxShown)) continue;
            checked++;
            // The player picked something other than best and other than the shown top (worst case: no "even" wording).
            const other = ev.findIndex((_, i) => i !== best && shown(ev[i]) < maxShown);
            const s = scorePreflop(r, h, other >= 0 ? other : best);
            if (!pfdTopNote(s, lb, r.actions)) bad.push(`${stack}bb ${kind} h${h} ${ev.map((e) => e.toFixed(4)).join('/')} best ${lb[best]}`);
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(0);
    console.log(`checked ${checked}, without note ${bad.length}`);
    expect(bad.slice(0, 10)).toEqual([]);
  }, 300_000);
});
