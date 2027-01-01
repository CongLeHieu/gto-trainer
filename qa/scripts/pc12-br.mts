// poker-critic realism 12: the hero's grade per hand class (overcallEv against the cut ranges) at one node, next to what the cut range and the one-caller solution do.
// npx vite-node qa/scripts/pc12-br.mts stacks hero opener(-1 = open) [deals]
import { HAND_CLASSES } from '../../src/lib/hands';
import { overcallEv } from '../../src/lib/overcall';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { rangeWidth, realStrategy } from '../../src/lib/shortRanges';
import { canPlayOut, resolveHand } from '../../src/lib/tourneyRun';
import { studyReport } from '../../src/lib/study';
import { shippedTieMatrix } from '../../tests/helpers';
const m = shippedTieMatrix(), all = (x: number) => HAND_CLASSES.map(() => x), deals = +(process.argv[5] ?? 6000);
const stacks = process.argv[2].split(',').map(Number), hero = +process.argv[3], op = +process.argv[4], n = stacks.length;
const game: any = { stacks, ante: { type: 'bb', amount: +(process.env.ANTE ?? 1) }, mode: 'chipEV' }, raw = solveMultiPushFold(m, game, { evs: true }) as any, real = realStrategy(game, raw);
const WORST = HAND_CLASSES.findIndex((c) => c.label === '32o'); // folded seats hold a hand that folds
const k = op < 0 ? hero : op, mine = (s: any, h: number) => (op < 0 ? s.push[hero][h] : s.call[op][hero][h]);
const lab = all(0) as any[]; let out = 0;
const rep: any = studyReport(m, game, raw, op < 0 ? { action: 'open', hero, opener: hero } as any : { action: 'call', hero, opener: op } as any, { bf: false } as any);
HAND_CLASSES.forEach((c, h) => {
  const cc = c.combos[0], rest = Array.from({ length: 52 }, (_, i) => i).filter((x) => !cc.includes(x));
  const open = real.push[k].findIndex((x) => x > 0.99), cards = stacks.map((_, p) => (p === hero ? [cc[0], cc[1]] : [rest[2 * p], rest[2 * p + 1]]));
  const plan: any = { no: 1 + h, stacks, game, heroPos: hero, cards, cls: stacks.map((_, p) => (p === hero ? h : p === op ? open : WORST)), u: stacks.map((_, p) => (p === op ? 0 : 0.9999999)), board: rest.slice(-5), left: 500, labels: stacks.map((_, p) => `S${p}`) };
  const fold168 = { ...real, push: real.push.map((r, p) => (p === op ? r : all(0))), call: real.call.map((r) => r?.map(() => all(0))) };
  const turn: any = resolveHand(plan, fold168 as any);
  if (!turn.stop || turn.stop.action !== (op < 0 ? 'open' : 'call')) throw new Error('no turn ' + JSON.stringify(turn.stop));
  if (canPlayOut(plan, turn, real.off)) out++;
  lab[h] = overcallEv(plan, real, turn, deals)!;
});
const f = (r: number[]) => rangeWidth(r).toFixed(0), pos = lab.map((e) => +(e.diff > 0)), list = (q: (h: number) => boolean) => HAND_CLASSES.map((c, h) => [c, h] as const).filter(([, h]) => q(h)).map(([c, h]) => `${c.label}${lab[h].diff >= 0 ? '+' : ''}${lab[h].diff.toFixed(2)}`).join(' ');
console.log(`== ${stacks.join('/')} hero ${hero} ${op < 0 ? 'open' : `vs ${op}`} off ${real.off[k]} playout ${out}/169 | one ${f(raw && HAND_CLASSES.map((_, h) => mine(raw, h)))} cut ${f(HAND_CLASSES.map((_, h) => mine(real, h)))} graded best=play ${f(pos)} | clear play (>+0.3) ${f(lab.map((e) => +(e.diff > 0.3)))} tie ${f(lab.map((e) => +(Math.abs(e.diff) <= 0.3)))}`);
console.log('  cut range plays but graded as mistake (<-0.3):', list((h) => mine(real, h) > 0.5 && lab[h].diff < -0.3) || '-');
console.log('  cut range folds but fold graded mistake (>0.3):', list((h) => mine(real, h) < 0.5 && lab[h].diff > 0.3) || '-');
console.log('  sample', ['AA', 'KK', '77', '22', 'AKs', 'A9o', 'A2o', 'KTo', 'K5s', 'QJs', 'JTs', '87s', 'Q8o', '76o', 'T4o', '72o', '32o'].map((l) => { const h = HAND_CLASSES.findIndex((c) => c.label === l); return `${l} ${lab[h].diff.toFixed(2)}±${lab[h].se.toFixed(2)}`; }).join(' '));
const sol = HAND_CLASSES.map((_, h) => rep.evAction[h] - rep.evFold[h]); // solver's own EV difference (one caller), same unit
if (process.env.SOL) console.log('  solver best=play', f(sol.map((x) => +(x > 0))), '; largest gaps playout minus solver', HAND_CLASSES.map((c, h) => [c.label, lab[h].diff - sol[h] / (rep.chipValue ?? 1)] as const).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 12).map(([l, x]) => `${l} ${x.toFixed(2)}`).join(' '));
