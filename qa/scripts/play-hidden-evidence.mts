// T-11c poker check: plays every bot type, stores the steps the notes and the evidence are made of.
// node node_modules/vite-node/dist/cli.mjs qa/scripts/play-hidden-evidence.mts <spot index> <active|passive> <seat> <seconds> <out.json> [first seed]
import { writeFileSync } from 'node:fs';
import { nodeDeps } from '../../tests/playHelpers';
import { playHand, PlayView } from '../../src/lib/play/playHand';
import { BOTS } from '../../src/lib/play/bots';
import { addHiddenHand, candidates, hideType, newSession } from '../../src/lib/play/hidden';
import { PLAY_SPOTS, Seat } from '../../src/lib/play/spots';

const [si, policy, seat, secs, out, first = "1"] = process.argv.slice(2), spot = PLAY_SPOTS[+si];
const choose = (seed: number) => (v: PlayView): number => {
  const o = v.ask!.options, raise = o.findIndex((x) => x.kind === 'raise' || x.kind === 'bet'), calm = o.findIndex((x) => x.kind === 'call' || x.kind === 'check');
  if (policy === 'passive') return calm >= 0 ? calm : raise; // opens, never 3-bets or bets
  return raise >= 0 && (calm < 0 || (seed * 7 + v.log.length * 3) % 5 < 3) ? raise : Math.max(calm, 0);
};
const types = candidates(spot, seat as Seat), pools: Record<string, unknown[]> = Object.fromEntries(types.map((b) => [b.id, []]));
const ms: Record<string, number[]> = {}, t0 = Date.now(), leak: string[] = [];
let same = 0, seed = +first, maxDiff = 0;
for (; Date.now() - t0 < +secs * 1000; seed++) {
  let gto: PlayView | null = null;
  for (const bot of types) {
    const d = nodeDeps(choose(seed), { iterations: 40 }), ex = d.exploit;
    d.exploit = async (...a) => { const t = performance.now(); const r = await ex(...a); (ms[bot.id] ??= []).push(performance.now() - t); return r; };
    const v = await playHand(spot, seat === 'random' ? seed % 2 === 0 : seat === 'opener', 7919 * seed, d, bot);
    const s = addHiddenHand({ ...newSession(spot, seat as Seat, () => 0), bot: bot.id }, v);
    pools[bot.id].push({ steps: s.steps, seen: v.log.flatMap((x) => (x.who === 'bot' && x.odds ? [{ freq: x.freq, c: x.chosen, odds: x.odds, street: x.street }] : [])) });
    // the same seed and the same line: is anything on the hidden page different from the hand against the GTO bot?
    const h = hideType(v), line = (x: PlayView) => x.log.map((q) => q.chosen).join();
    if (bot.id === 'gto') gto = h;
    else if (gto && line(gto) === line(h)) {
      same++;
      h.log.forEach((q, i) => {
        const g = gto!.log[i];
        if (q.grade !== g.grade || q.noGrade !== g.noGrade || !q.freq !== !g.freq) leak.push(`${bot.id} #${seed} ${q.street} ${q.who} ${g.grade}/${g.noGrade} -> ${q.grade}/${q.noGrade}`);
        [...(q.freq ?? []), q.equity ?? 0].forEach((x, k) => { maxDiff = Math.max(maxDiff, Math.abs(x - [...(g.freq ?? []), g.equity ?? 0][k])); });
      });
    }
  }
}
writeFileSync(out, JSON.stringify(pools));
console.log(spot.id, policy, seat, 'hands/type', seed - +first, '| same line as GTO', same, 'max diff shown freq/equity', maxDiff.toFixed(4), 'grade differences', leak.length, leak.slice(0, 4),
  '| exploit ms', Object.entries(ms).map(([k, x]) => `${k} ${(x.reduce((a, b) => a + b, 0) / x.length).toFixed(0)}`).join(', '));
