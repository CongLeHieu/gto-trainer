// QA B-44b poker-critic: chipEV vs ICM (shipped approximation: later openers chipEV) vs ICM full backward chain.
// Usage: SPOTS="6,20,bubble,3;9,30,finalTable,0" ROOT=... node node_modules/vite-node/vite-node.mjs qa/scripts/b44b/icm-compare.ts
const ROOT = process.env.ROOT!;
const P = await import(process.env.PF ?? `${ROOT}/src/lib/preflop.ts`);
const { preflopFoldValue, preflopIcmPayoff, preflopIcmGame } = await import(`${ROOT}/src/lib/preflopIcm.ts`);
const T = await import(`${ROOT}/src/lib/tournament.ts`);
const { HAND_CLASSES } = await import(`${ROOT}/src/lib/hands.ts`);
const { shippedTieMatrix } = await import(`${ROOT}/tests/helpers.ts`);
const m = shippedTieMatrix();
const FULL = process.env.FULL !== '0';

const C = HAND_CLASSES.map((h: any) => h.combos.length);
const pct = (node: any, a: number, w?: ArrayLike<number>) => {
  let x = 0, d = 0;
  for (let h = 0; h < C.length; h++) { const ww = C[h] * (w ? w[h] : 1); x += node.freq[a][h] * ww; d += ww; }
  return d > 0 ? (100 * x) / d : NaN;
};
const row = (node: any, w?: ArrayLike<number>) => node ? node.actions.map((a: string, i: number) => `${a} ${pct(node, i, w).toFixed(1)}`).join(' / ') : '-';
const tv = (a: any, b: any, w?: ArrayLike<number>) => { // combo-weighted mean total variation
  if (!a || !b) return NaN;
  let x = 0, d = 0;
  for (let h = 0; h < C.length; h++) { let t = 0; for (let i = 0; i < a.freq.length; i++) t += Math.abs(a.freq[i][h] - b.freq[i][h]); const ww = C[h] * (w ? w[h] : 1); x += (t / 2) * ww; d += ww; }
  return (100 * x) / d;
};
const maxTv = (a: any, b: any, w?: ArrayLike<number>) => { let mx = 0, arg = -1; if (!a || !b) return ''; for (let h = 0; h < C.length; h++) { if (w && w[h] < 0.02) continue; let t = 0; for (let i = 0; i < a.freq.length; i++) t += Math.abs(a.freq[i][h] - b.freq[i][h]); if (t / 2 > mx) { mx = t / 2; arg = h; } } return `${HAND_CLASSES[arg]?.label} ${(100 * mx).toFixed(0)}%`; };

for (const spot of (process.env.SPOTS ?? '6,20,bubble,3').split(';')) {
  const [ns, ss, stage, ks] = spot.split(',');
  const n = +ns, s = +ss, k = +ks;
  const st = { ...T.defaultSettings(), tableSize: n, stage };
  const settings = { ...st, playersLeft: T.defaultPlayersLeft(st) };
  const ig = preflopIcmGame(settings, s);
  if (!('game' in ig)) { console.log(spot, 'no icm', ig.reason); continue; }
  const g = { n, stackBb: s, ante: settings.ante, openBb: settings.open.openBb };
  const pay = preflopIcmPayoff(ig.game);
  const chip: any[] = [];
  for (let j = n - 2; j >= k; j--) chip[j] = P.solvePreflopOpener(m, g, j);
  let Va: any = P.preflopWalkValue(g, pay); for (let j = n - 2; j > k; j--) Va = P.preflopSeatValues(m, g, j, P.resultProfile(chip[j]), { payoff: pay, foldValue: Va });
  const ra = P.solvePreflopOpener(m, g, k, { payoff: pay, foldValue: Va });
  let rf: any = null, Vf: any = null;
  if (FULL) {
    let v = P.preflopWalkValue(g, pay);
    for (let j = n - 2; j > k; j--) {
      const rj = P.solvePreflopOpener(m, g, j, { payoff: pay, foldValue: v });
      v = P.preflopSeatValues(m, g, j, P.resultProfile(rj), { payoff: pay, foldValue: v });
    }
    Vf = v;
    rf = P.solvePreflopOpener(m, g, k, { payoff: pay, foldValue: Vf });
  }
  const L = chip[k].labels;
  console.log(`\n=== ${n}-max ${s}bb ${stage} (left ${settings.playersLeft}, paid ${ig.game.payouts.length}) opener ${L[k]} | chipValue ${pay.chipValue.toExponential(3)} approx ${pay.approx()} | ICM expl ${ra.exploitability.toFixed(4)} conv ${ra.converged}`);
  console.log(`fold value of ${L[k]}: approx ${Va[k].toFixed(3)}${FULL ? ` full ${Vf[k].toFixed(3)}` : ''} | all seats approx ${Array.from(Va, (x: number) => x.toFixed(3)).join(' ')}${FULL ? ` | full ${Array.from(Vf, (x: number) => x.toFixed(3)).join(' ')}` : ''}`);
  const rs: [string, any][] = [['chip', chip[k]], ['icmA', ra]];
  if (rf) rs.push(['icmF', rf]);
  for (const [nm, r] of rs) console.log(`  ${nm} open: ${row(r.open)}`);
  if (rf) console.log(`  open TV approx-vs-full ${tv(ra.open, rf.open).toFixed(2)}% (max ${maxTv(ra.open, rf.open)}) ; chip-vs-icmA ${tv(chip[k].open, ra.open).toFixed(2)}%`);
  const resp = [...new Set([k + 1, n - 2, n - 1])].filter((j) => j > k && j < n);
  for (const j of resp) {
    for (const [nm, r] of rs) {
      const raiseW = r.open.freq[r.open.actions.indexOf('raise')];
      const jamW = r.open.freq[r.open.actions.indexOf('allin')];
      const vr = r.vsRaise[j];
      const tbW = vr ? vr.freq[vr.actions.indexOf('raise')] : null;
      // opener vs 3-bet: weight = opener's raise freq; j vs 4-bet jam: j's 3-bet freq
      console.log(`  ${nm} ${L[j]} vsRaise: ${row(vr)} | vsJam: ${row(r.vsJam[j])} | ${L[k]} vs3bet: ${row(r.vs3bet[j], raiseW)} | ${L[j]} vs4betJam: ${tbW ? row(r.vs4bet[j], tbW) : '-'} | ${L[k]} vsRJ: ${row(r.vsResponderJam[j], raiseW)}`);
    }
    if (rf) console.log(`  ${L[j]} TV approx-vs-full vsRaise ${tv(ra.vsRaise[j], rf.vsRaise[j]).toFixed(2)}% vsJam ${tv(ra.vsJam[j], rf.vsJam[j]).toFixed(2)}%`);
  }
}
