import { bountyBb, gameFromSettings } from '../../src/lib/pushfoldMulti';
import { defaultSettings, withEventType, withStage } from '../../src/lib/tournament';
import { A, evw, f, HAND_CLASSES, ix, lab, real, rep, solve, w } from './pc13-lib.mts';
import * as pf from '../../src/lib/pushfoldMulti';
const conflict = (name: string, g: any, k: number, j = k) => { const r = solve(g), c = real(g, r), x = rep(g, r, j, k), row = j === k ? c.push[k] : c.call[k][j], n = g.stacks.length;
  const bad = HAND_CLASSES.map((h, i) => [h.label, row[i], x.diffBb[i]] as const).filter(([, q, d]) => (q > .5 && d < -.15) || (q < .5 && d > .15)).sort((a, b) => Math.abs(b[2]) - Math.abs(a[2]));
  console.log(`\n${name} ${lab(n)[j]}${j === k ? ' open' : ' vs ' + lab(n)[k]}: table/chart ${f(w(row))}% drill ${f(evw(x))}% (one caller ${f(w(j === k ? r.push[k] : r.call[k][j]))}%) conflicts>0.15bb: ${bad.length} classes, ${f(w(HAND_CLASSES.map((h) => bad.some((b) => b[0] === h.label) ? 1 : 0)))}% | ${bad.slice(0, 10).map(([l, q, d]) => `${l} ${q > .5 ? 'IN' : 'OUT'} ${f(d, 2)}`).join(', ')}`); };
const C = { ante: A.bb, mode: 'chipEV' };
for (const stage of ['mid', 'finalTable'] as const) for (const mode of ['chipEV', 'icm'] as const) { const s = withStage(withEventType(defaultSettings(), 'pko'), stage);
  s.stacks = [9, 4, 30, 5, 18, 4, 40, 6].slice(0, s.tableSize) as never; if (stage === 'mid') s.stacks = Array(s.tableSize).fill(5) as never;
  const q = gameFromSettings(s, { mode, stackSource: 'settings', uniformBb: 4, pko: true, fgs: 0 } as never); if (q.errors.length) { console.log(q.errors); continue; }
  const u = q.game.bounty!.units[0]; console.log(`\nsettings PKO ${stage} ${mode}: seats ${q.game.stacks.length} 1x bounty ${f(bountyBb(s)!, 2)}bb, units ${f(u, 2)} avg ${s.avgStackBb} [${q.game.stacks}]`); conflict(`PKO ${stage} ${mode} 4bb`, q.game, 0); conflict(`PKO ${stage} ${mode} 4bb`, q.game, 0, q.game.stacks.length - 2); conflict(`PKO ${stage} ${mode} 4bb`, q.game, q.game.stacks.length - 3); }
