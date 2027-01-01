// Realism-6: real hands of playTable where the grade is turned round after the hero's own open size, and against a 13bb open-jam.
import { HAND_CLASSES } from '../../src/lib/hands';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { playTable } from '../../src/lib/play/tableHand';
import { dealPlan, defaultRunConfig, startRun } from '../../src/lib/tourneyRun';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';
import { nodeDeps, preflopOf } from '../../tests/playHelpers';
import { shippedTieMatrix } from '../../tests/helpers';
const base = withEventType(withFieldSize(sitePreset('gg'), 1000), 'freezeout'), c = (s: string) => '23456789TJQKA'.indexOf(s[0]) * 4 + 'cdhs'.indexOf(s[1]), cls = (l: string) => HAND_CLASSES.findIndex((x) => x.label === l);
const p0 = dealPlan(startRun(base, { ...defaultRunConfig(base), start: 'mid', avgBb: 10, model: 'chipEV' }, 5)), memo = new Map<string, ReturnType<typeof preflopOf>>();
const pre: typeof preflopOf = (g, k) => { const key = JSON.stringify([g, k]); let r = memo.get(key); if (!r) memo.set(key, (r = preflopOf(g, k))); return r; };
const junk = [['7c', '2d', '72o'], ['8c', '3d', '83o'], ['9c', '2h', '92o'], ['7d', '3h', '73o'], ['8d', '2c', '82o'], ['9s', '3c', '93o'], ['6c', '2s', '62o'], ['7h', '4c', '74o']];
async function hand(name: string, stacks: number[], hero: number, cards: Record<number, string[]>, choose: unknown) {
  const all = junk.map((x, p) => cards[p] ?? x), plan = { ...p0, stacks, heroPos: hero, game: { ...p0.game, stacks }, cards: all.map((x) => [c(x[0]), c(x[1])] as [number, number]), cls: all.map((x) => cls(x[2])), board: ['Ts', '5s', '4h', 'Js', '8h'].map(c) };
  const sol = solveMultiPushFold(shippedTieMatrix(), plan.game, { evs: false, maxIterations: 300 });
  for (let i = 0; i < 30; i++) {
    const v = await playTable({ ...plan, no: i + 1 }, { openBb: 2, sbLimp: true, strat: sol as never }, { preflop: pre, solve: nodeDeps(() => 0, { iterations: 6 }).solve, show: () => {}, choose: choose as never });
    const d = v.decisions[v.decisions.length - 1];
    if (!d || d.street !== 'preflop' || !/all-in$/.test(d.title)) continue;
    console.log(`${name} (try ${i}): ${v.acts.filter((a) => a.text !== 'Fold' || a.seat === hero).map((a) => `${plan.labels[a.seat]} ${a.text}`).join(', ')} | ${d.title}: ${d.options[d.chosen].label}, pot ${d.pot.toFixed(1)} -> ${d.grade ?? d.reason} ${d.loss?.map((x, k) => `${d.options[k].label} -${x.toFixed(2)}`).join(' / ')}`);
    return;
  }
  console.log(name, 'never jammed');
}
type V = { ask: { options: { kind: string }[] }; acts: { text: string }[] };
const call = (v: V) => v.ask.options.findIndex((o) => o.kind === 'call');
const openTo = (x: number, w: string) => (v: V) => (v.acts.every((a) => a.text === 'Fold') ? { to: x } : w === 'fold' ? 0 : call(v));
const S = [30, 30, 30, 30, 30, 18, 30, 30];
for (const [l, a, b] of [['KJo', 'Kh', 'Jd'], ['A5s', 'Ad', '5d'], ['T9s', 'Td', '9d']]) for (const w of ['call', 'fold']) await hand(`LJ ${l} opens 8bb, BTN 18bb holds AKo, hero ${w}s`, S, 2, { 2: [a, b, l], 5: ['Ac', 'Ks', 'AKo'] }, openTo(8, w));
{ const T = Array(8).fill(30); T[0] = 13; for (const [l, a, b] of [['22', '2h', '2s'], ['33', '3s', '3h'], ['KQo', 'Kh', 'Qd']]) for (const w of ['call', 'fold']) await hand(`UTG 13bb jams, BB ${l} ${w}s`, T, 7, { 0: ['Ac', 'Kd', 'AKo'], 2: ['9c', '8s', '98o'], 7: [a, b, l], ...(l === '22' ? { 4: ['8d', '4d', '84o'], 6: ['6c', '4s', '64o'] } : {}) }, (v: V) => (w === 'call' ? call(v) : 0)); }
