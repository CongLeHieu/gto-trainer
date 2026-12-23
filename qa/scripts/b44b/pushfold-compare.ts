// QA B-44b: push/fold multiway (chipEV / ICM) at the same settings, for comparison with the preflop ICM jam / call frequencies.
// SPOTS="6,20,bubble" (n, stack, stage); prints each opener's push % and BB / SB call % vs that push.
const ROOT = process.env.ROOT!;
const { gameFromSettings, solveMultiPushFold } = await import(`${ROOT}/src/lib/pushfoldMulti.ts`);
const T = await import(`${ROOT}/src/lib/tournament.ts`);
const { HAND_CLASSES } = await import(`${ROOT}/src/lib/hands.ts`);
const { shippedTieMatrix } = await import(`${ROOT}/tests/helpers.ts`);
const m = shippedTieMatrix();
const C = HAND_CLASSES.map((h: any) => h.combos.length);
const pc = (f: ArrayLike<number>) => { let x = 0; for (let h = 0; h < C.length; h++) x += f[h] * C[h]; return ((100 * x) / 1326).toFixed(1); };
for (const spot of (process.env.SPOTS ?? '6,20,bubble').split(';')) {
  const [ns, ss, stage] = spot.split(',');
  const n = +ns, s = +ss;
  const st = { ...T.defaultSettings(), tableSize: n, stage };
  const settings = { ...st, playersLeft: T.defaultPlayersLeft(st) };
  for (const mode of ['chipEV', 'icm']) {
    const sg = gameFromSettings(settings, { mode, stackSource: 'uniform', uniformBb: s, pko: false } as any);
    const r = solveMultiPushFold(m, sg.game, {});
    const parts = [];
    for (let k = 0; k < n - 1; k++) parts.push(`${r.labels[k]} push ${pc(r.push[k])} (SB call ${k < n - 2 ? pc(r.call[k][n - 2]) : '-'}, BB call ${pc(r.call[k][n - 1])})`);
    console.log(`${n}-max ${s}bb ${stage} ${mode}: ${parts.join(' | ')}`);
  }
}
