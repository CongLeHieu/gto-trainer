// poker-critic realism 12: in default tournament runs near the bubble (ICM), how often realStrategy cuts shoves although nearly nobody calls
// (two callers are then rare, so the one-caller solution is right). Hero node: the same cut judged by overcallEv (ICM, side pots exact) against the cut ranges.
import { HAND_CLASSES } from '../../src/lib/hands';
import { overcallEv } from '../../src/lib/overcall';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { rangeWidth, realStrategy } from '../../src/lib/shortRanges';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';
import { dealPlan, defaultRunConfig, resolveHand, startRun } from '../../src/lib/tourneyRun';
import { shippedTieMatrix } from '../../tests/helpers';
const m = shippedTieMatrix(), ev = (process.argv[2] ?? 'freezeout') as never, K = +(process.argv[3] ?? 25), start = (process.argv[4] ?? 'nearBubble') as never, f = (r: any) => rangeWidth(r).toFixed(0);
let nodes = 0, offs = 0, pushCut = 0, tight = 0, tested = 0; const W = HAND_CLASSES.findIndex((c) => c.label === '32o'), t0 = Date.now(); const rows: string[] = [];
for (let seed = 1; seed <= K && Date.now() - t0 < 400e3; seed++) {
  const s = withEventType(withFieldSize(sitePreset('gg'), 1000), ev), st = startRun(s, { ...defaultRunConfig(s), start }, seed), plan: any = dealPlan(st), { game } = plan, n = plan.stacks.length;
  const raw = solveMultiPushFold(m, game, { evs: false }) as any, real = realStrategy(game, raw);
  for (let p = 0; p < n - 1; p++) {
    nodes++; if (real.off[p]) offs++;
    const a = rangeWidth(raw.push[p]), b = rangeWidth(real.push[p]); if (a < b + 5) continue;
    pushCut++;
    const q = raw.call[p].slice(p + 1).map((r: any) => (r?.length ? rangeWidth(r) / 100 : 0)), none = q.reduce((x: number, y: number) => x * (1 - y), 1), one = q.reduce((x: number, y: number) => x + (y < 1 ? (none * y) / (1 - y) : 0), 0), two = 1 - none - one;
    const isTight = two < 0.4; if (isTight) tight++;
    let br = '';
    if (isTight && tested < 20) { tested++;
      let w = 0, tot = 0, best = '', bd = 0;
      HAND_CLASSES.forEach((c, h) => { if (!(raw.push[p][h] > 0.5 && real.push[p][h] < 0.5)) return; const cc = c.combos[0], rest = Array.from({ length: 52 }, (_, i) => i).filter((x) => !cc.includes(x));
        const pl: any = { ...plan, heroPos: p, cls: plan.cls.map((_: number, i: number) => (i === p ? h : W)), u: plan.u.map(() => 0.9999999), cards: plan.cards.map((_: any, i: number) => (i === p ? [cc[0], cc[1]] : [rest[2 * i], rest[2 * i + 1]])), board: rest.slice(-5) };
        const turn: any = resolveHand(pl, { ...real, push: real.push.map(() => HAND_CLASSES.map(() => 0)) }); const e = overcallEv(pl, process.env.RAW ? { push: raw.push, call: raw.call, forced: raw.forced } : real, turn, 2500)!; tot += c.combos.length; if (e.diff > 0) w += c.combos.length; if (e.diff > bd) { bd = e.diff; best = c.label; } });
      br = `| of the hands cut, ${Math.round((100 * w) / tot)}% are profitable shoves by overcallEv (most: ${best} +${bd.toFixed(2)}bb)`; }
    rows.push(`seed ${seed} ${game.mode} ${plan.stacks.map((x: number) => x.toFixed(0)).join('/')} seat ${p}: shove ${f(raw.push[p])} -> ${f(real.push[p])}, callers ${q.map((x: number) => Math.round(100 * x)).join(',')}, P(2+ callers) ${(100 * two).toFixed(0)}% ${br}`);
  }
}
console.log(ev, start, 'seats', nodes, 'off', offs, 'shove cut > 5 points', pushCut, 'of which P(2+ callers) < 10%:', tight, `${((Date.now() - t0) / 1000).toFixed(0)}s`); console.log(rows.slice(0, 24).join('\n'));
