// QA T-11a reviewer checks: where the bot has no allowed action, and ungradable (NaN) hands in solved flops.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { HAND_CLASSES } from '../../src/lib/hands';
import { preflopReport } from '../../src/lib/preflopStudy';
import { preflopSizes } from '../../src/lib/preflop';
import { preflopSpot } from '../../src/lib/postflop/preflopSpot';
import { decodeFlop } from '../../src/lib/play/flopSet';
import { PLAY_BB, PLAY_SPOTS, playGame } from '../../src/lib/play/spots';
import { preflopOf } from '../../tests/playHelpers';
for (const spot of PLAY_SPOTS) {
  const g = playGame(spot), k = spot.opener, res = await preflopOf(g, k), sz = preflopSizes(g, k);
  const pots = new Map(spot.pots.map((p) => [p, preflopSpot(g, res, PLAY_BB, p)]));
  console.log(spot.id, '3bet', sz.threeBet[PLAY_BB], '4bet', sz.fourBet[PLAY_BB], 'pots', [...pots].map(([p, s]) => `${p}:${s ? `${s.pot}/${s.stack} ${s.shares.map((x) => x.toFixed(3))}` : 'null'}`).join(' '));
  for (const kind of ['rfi', 'vsRaise', 'vs3bet', 'vsJam', 'vs3betJam', 'vs4betJam'] as const) {
    const opener = kind === 'rfi' || kind === 'vs3bet' || kind === 'vs3betJam';
    let r; try { r = preflopReport(res, opener ? { kind, hero: k, opener: k, responder: PLAY_BB } : { kind, hero: PLAY_BB, opener: k }); } catch (e) { console.log('  ', kind, 'none', (e as Error).message); continue; }
    let moved = 0, all = 0; const forced: string[] = [];
    HAND_CLASSES.forEach((hc) => {
      const reach = (r.reach ? r.reach[hc.index] : 1) * hc.combos.length; all += reach;
      let ok = 0, bad = 0;
      r.actions.forEach((a, i) => {
        const f = r.freq[i][hc.index];
        const pot = a === 'raise' ? (kind === 'rfi' ? 'srp' : 'threeBetPot') : a === 'call' ? (kind === 'vsRaise' ? 'srp' : kind === 'vs3bet' ? 'threeBetPot' : null) : null;
        const s = pot && pots.get(pot);
        const allowed = !(a === 'fold' && kind === 'rfi') && (!pot || (!!s && s.ranges[s.seats.indexOf(opener ? k : PLAY_BB)][hc.index] > 0));
        if (allowed) ok += f; else bad += f;
      });
      if (kind !== 'rfi') { moved += reach * bad; if (bad > 0.02 && reach > 0) forced.push(`${hc.label}:${bad.toFixed(2)}${ok <= 0 ? '!' : ''}@${reach.toFixed(2)}`); }
    });
    console.log('  ', kind, r.actions.join('/'), 'dropped share', (moved / all).toFixed(4), forced.slice(0, 14).join(' '), forced.length);
  }
}
const dir = process.argv[2];
if (dir && existsSync(dir)) {
  let nan = 0, rows = 0, minOff = 0, noChoiceBad = 0;
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.json'))) {
    const s = decodeFlop(JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')), [0, 1, 2, 3]);
    for (const [id, l] of s.loss) {
      const n = s.sol.nodes[id]; if (n.type !== 'decision') continue;
      const nh = s.sol.hands[n.player].length;
      for (let h = 0; h < nh; h++) { rows++; const mine = n.actions.map((_, a) => l[a * nh + h]); if (Math.min(...mine) > 0) { minOff++; if (mine.every((x) => x === mine[0])) nan++; } if (n.actions.reduce((t, _, a) => t + n.strategy[a * nh + h], 0) < 0.999) noChoiceBad++; }
    }
  }
  console.log({ rows, minOff, allEqual: nan, noChoiceBad });
}
