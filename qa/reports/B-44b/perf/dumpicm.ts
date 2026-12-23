// Dumps chipEV + ICM results (fixed inputs) for the bit-identity check of the lazy-terminal patch.
const ROOT = process.env.ROOT!;
const fs = await import('node:fs');
const P = await import(`${ROOT}/src/lib/preflop.ts`);
const I = await import(`${ROOT}/src/lib/preflopIcm.ts`);
const T = await import(`${ROOT}/src/lib/tournament.ts`);
const { shippedTieMatrix } = await import(`${ROOT}/tests/helpers.ts`);
const m = shippedTieMatrix();
const ser = (r: any) => JSON.parse(JSON.stringify(r, (_k, v) => (ArrayBuffer.isView(v) ? Array.from(v as any) : v)));
const out: any = {};
for (const [n, s, k, stage] of [[9, 15, 0, 'bubble'], [9, 30, 6, 'bubble'], [6, 20, 2, 'nearBubble'], [2, 30, 0, 'finalTable']] as const) {
  const s0 = { ...T.defaultSettings(), tableSize: n, stage, eventType: 'freezeout', bounty: undefined } as any;
  const st = { ...s0, playersLeft: T.defaultPlayersLeft(s0) };
  const icm = (I.preflopIcmGame(st, s) as any).game;
  const g = { n, stackBb: s, ante: st.ante, openBb: 2 };
  const later: any[] = [];
  for (let j = k; j <= n - 2; j++) later[j] = P.solvePreflopOpener(m, g, j, { maxIterations: 120, target: 0 });
  const pay = I.preflopIcmPayoff(icm);
  const fv = I.preflopFoldValue(m, g, k, (j: number) => P.resultProfile(later[j]), pay);
  const r = P.solvePreflopOpener(m, g, k, { payoff: pay, foldValue: fv, maxIterations: 150, target: 0 });
  out[`${n}-${s}-${k}`] = { chip: ser(later[k]), fv: Array.from(fv), icm: ser(r), approx: pay.approx() };
}
fs.writeFileSync(process.env.OUT!, JSON.stringify(out));
