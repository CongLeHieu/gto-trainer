// What follows the hero's 2.5bb open when he is first in, any two cards (Chơi cả giải, Live 9-max): npx vite-node qa/scripts/realism11-opens.mts [avgBb] [seconds] [hero seat: 0 UTG .. 7 SB] [seed]
import { playTable } from '../../src/lib/play/tableHand';
import { dealPlan, defaultRunConfig, startRun } from '../../src/lib/tourneyRun';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';
import { nodeDeps } from '../../tests/playHelpers';
import { preflopService } from '../../src/lib/preflopService';
import { PREFLOP_GRID_ID } from '../../src/lib/preflopGridId';
import { readFileSync } from 'node:fs';
import { shippedTieMatrix } from '../../tests/helpers';
const [avg = '40', secs = '200', seat = '6', seed = '1'] = process.argv.slice(2);
const base = { ...withEventType(withFieldSize(sitePreset('live'), 1000), 'freezeout'), tableSize: 9 };
const svc = preflopService({ m: shippedTieMatrix(), fetchFile: async (name) => JSON.parse(readFileSync(new URL(`../../public/preflop/${PREFLOP_GRID_ID}/${name}.json`, import.meta.url), 'utf8')) });
const t0 = Date.now(), out: Record<string, number> = {}, bump = (k: string) => { out[k] = (out[k] ?? 0) + 1; };
let hands = 0;
for (let i = 0; Date.now() - t0 < +secs * 1000; i++) {
  const st = startRun(base, { ...defaultRunConfig(base), start: 'early' as never, avgBb: +avg as never, autoFold: false }, +seed * 1000 + i);
  const hero = st.seats.findIndex((x) => x?.id === 0); st.button = (hero + 6 - +seat + 9) % 9;
  const plan = dealPlan(st); if (plan.heroPos !== +seat) throw new Error(`seat ${plan.heroPos}`);
  const deps = nodeDeps(() => 0, { iterations: 5 }); let opened = false; hands++;
  const v = await playTable(plan, { openBb: base.open.openBb, sbLimp: base.open.sb === 'limpRaise', autoFold: false }, {
    preflop: (g, k, icm) => svc.get(g, k) as never, solve: async () => { throw new Error('no solve'); }, show: () => {},
    choose: async (x) => { const o = x.ask!.options, at = (k: string) => o.findIndex((y) => y.kind === k); if (x.ask!.street === 'preflop' && x.acts.every((a) => a.text === 'Fold') && at('raise') >= 0) { opened = true; return at('raise'); } return at('check') >= 0 ? at('check') : at('fold'); },
  }).catch((e) => { bump(`err ${(e as Error).message}`); return null; });
  if (!opened) { bump('not first in'); continue; }
  if (!v) continue;
  const k = v.acts.findIndex((a) => a.seat === plan.heroPos), rest = v.acts.slice(k + 1).filter((a) => a.street === 'preflop' && a.seat !== plan.heroPos && a.text !== 'Fold');
  bump(rest.length ? (rest.some((a) => /^All-in/.test(a.text)) ? 'all-in' : rest.some((a) => /^Raise/.test(a.text)) ? '3-bet' : 'call only') : 'all fold');
  if (rest.some((a) => a.seat === 8)) bump('(BB plays on)');
}
console.log(JSON.stringify({ avg, seat, hands, out }));
