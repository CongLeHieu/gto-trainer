// Fair grades (fairGrade.ts) at the heads-up depths: normal plays graded worse than right, junk plays graded right.
import { preflopOf } from '../../tests/playHelpers';
import { preflopReport } from '../../src/lib/preflopStudy';
import { fairPreflop } from '../../src/lib/play/fairGrade';
import { isGood } from '../../src/lib/drill';
import { huSpot, playGame } from '../../src/lib/play/spots';
import { HAND_CLASSES } from '../../src/lib/hands';
const n = (l: string) => (l.length === 2 ? 6 : l[2] === 's' ? 4 : 12);
for (const bb of (process.argv[2] ?? '38,30,25,20,17,14').split(',').map(Number)) {
  const res = await preflopOf(playGame(huSpot(bb)), 0);
  for (const kind of ['rfi', 'vsRaise', 'vsLimp', 'vsIso', 'vs3bet', 'vs3betJam', 'vsLimpJam', 'vsJam']) {
    let r; try { r = preflopReport(res, { kind, hero: kind === 'rfi' ? 0 : 1, opener: 0 } as never); } catch { continue; }
    if (!r?.actions) continue;
    const tot = (a: number) => HAND_CLASSES.reduce((s, h, c) => s + n(h.label) * r.freq[a][c], 0) / 13.26;
    console.log(`\n${bb}bb ${kind}: ${r.actions.map((a, i) => `${a} ${tot(i).toFixed(0)}%`).join(', ')}`);
    r.actions.forEach((a, i) => {
      const good: string[] = [], bad: string[] = [], nog: string[] = [], eased: string[] = [];
      HAND_CLASSES.forEach((h, c) => { const f = fairPreflop(r, c, i); (f.grade === null ? nog : isGood(f.grade) ? (f.note && f.best !== i ? eased : good) : bad).push(h.label + (f.grade && !isGood(f.grade) && f.grade !== 'inaccuracy' ? '!' : '')); });
      const w = (x: string[]) => (x.reduce((s, l) => s + n(l.replace('!', '')), 0) / 13.26).toFixed(0) + '%';
      console.log(` ${a}: right ${w(good)}, eased ${w(eased)} [${eased.join(' ')}], none ${w(nog)}, bad ${w(bad)}`);
      if (process.argv[3]) console.log(`   bad: ${bad.join(' ')}\n   good: ${good.join(' ')}`);
    });
  }
}
