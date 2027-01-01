// The bubble push/fold table of uneven-pfcheck.mts in ICM: bounty at 0, the new value and the value before realism-8 (1.5 cash / prize pool); and the early / mid value inside the drill's own tables.
import { bountyPayoff, gameFromSettings, gameUtility, solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { HAND_CLASSES } from '../../src/lib/hands';
import { sitePreset, withEventType, withFieldSize, withStage } from '../../src/lib/tournament';
import { shippedTieMatrix } from '../../tests/helpers';
const m = shippedTieMatrix(), W = HAND_CLASSES.map((h) => h.combos.length), pct = (f: ArrayLike<number>) => (W.reduce((a, w, i) => a + w * f[i], 0) / 13.26).toFixed(0);
for (const [stage, st] of [['bubble', [30, 60, 14, 22, 12, 35, 10, 41]], ['finalTable', [30, 60, 14, 22, 12, 35, 10, 41]]] as const) {
  const s: any = { ...withStage(withEventType(withFieldSize(sitePreset('gg'), 1000), 'pko'), stage), stacks: [...st] };
  for (const k of ['none', 'new', 'old']) {
    const sg = gameFromSettings(s, { mode: 'icm', stackSource: 'settings', pko: k !== 'none', fgs: 0 } as any), g: any = sg.game;
    if (k === 'old') g.bounty.buyIn = 1.5 / 500;
    const r: any = solveMultiPushFold(m as any, g), cv = (gameUtility(g) as any).chipValue;
    const row = (k2: number) => r.call[k2].map((c: any) => (c.length === 169 ? pct(c) : '-')).join(' ');
    console.log(stage, k, '1x', (bountyPayoff(g, 1) / cv).toFixed(2), 'stacks', g.stacks.join('/'), 'push%', r.push.map(pct).join(' '), `| calls of CO ${g.stacks[4]}bb: ${row(4)} | of SB ${g.stacks[6]}bb: ${row(6)}`);
  }
}
