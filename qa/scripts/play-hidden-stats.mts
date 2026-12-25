// T-11c poker check, part 2: sessions drawn from the hands of play-hidden-evidence.mts. usage: <label> <spot index> <seat> <file...>
import { readFileSync } from 'node:fs';
import { BOTS, BotId } from '../../src/lib/play/bots';
import { evidence, HiddenStep, newSession, notes, tells } from '../../src/lib/play/hidden';
import { PLAY_SPOTS, Seat } from '../../src/lib/play/spots';
import { rng } from '../../src/lib/cards';
const [label, si, seat, ...files] = process.argv.slice(2), spot = PLAY_SPOTS[+si], rand = rng(5);
type H = { steps: HiddenStep[]; seen: { freq: number[] | null; c: number; odds: number[]; street: string }[] };
const pools: Record<string, H[]> = {};
for (const f of files) for (const [k, v] of Object.entries(JSON.parse(readFileSync(f, 'utf8')) as Record<string, H[]>)) (pools[k] ??= []).push(...v);
const ids = Object.keys(pools) as BotId[], N = 2000;
console.log(`== ${label}: hands per type ${pools.gto.length}`);
const sess = (bot: BotId, n: number) => ({ ...newSession(spot, seat as Seat, () => 0), bot, steps: Array.from({ length: n }, (_, i) => pools[bot][Math.floor(rand() * pools[bot].length)].steps.map((x) => ({ ...x, hand: i + 1 }))).flat() });
for (const n of [1, 3, 10, 20, 40]) {
  const right: Record<string, number> = {}, bins = Array.from({ length: 5 }, () => [0, 0, 0]);
  let tie = 0, falseLean = 0, reason = 0, reasonBad = 0, wrong = 0, noTell = 0, fl = 0;
  for (const bot of ids) for (let i = 0; i < N / 4; i++) {
    const s = sess(bot, n), e = evidence(s), of = (id: BotId) => e.find((x) => x.bot.id === id)!.p;
    right[bot] = (right[bot] ?? 0) + (e[0].p - of(bot) < 1e-12 ? 1 / e.filter((x) => e[0].p - x.p < 1e-12).length : 0);
    for (const x of e) { const b = bins[Math.min(4, Math.floor(x.p * 5))]; b[0]++; b[1] += x.p; b[2] += x.bot.id === bot ? 1 : 0; }
    for (const g of ids) if (g !== bot) {
      wrong++;
      if (of(g) > of(bot)) { reason++; if (of(g) < 0.5 * e[0].p) reasonBad++; } else if (Math.abs(of(g) - of(bot)) < 1e-9) falseLean++;
    }
    if (bot !== 'gto') { fl++; if (!tells(s).length) noTell++; }
  }
  console.log(`${n} hands: top type right`, ids.map((b) => `${b} ${Math.round(100 * right[b] / (N / 4))}%`).join(' '), `mean ${Math.round(100 * ids.reduce((a, b) => a + right[b], 0) / ids.length / (N / 4))}%`,
    '| calibration said->was', bins.map((b) => `${(b[1] / b[0]).toFixed(2)}->${(b[2] / b[0]).toFixed(2)}`).join(' '),
    `| of wrong guesses: exact tie ${(100 * falseLean / wrong).toFixed(0)}%, called reasonable ${(100 * reason / wrong).toFixed(0)}% of which under half of the top type ${(100 * reasonBad / Math.max(1, reason)).toFixed(0)}% | flawed without a tell ${(100 * noTell / fl).toFixed(0)}%`);
}
for (const id of ids) {
  const all = { ...newSession(spot, seat as Seat, () => 0), bot: id, steps: pools[id].flatMap((h) => h.steps) };
  console.log(id.padEnd(9), notes(all).map((x) => `[${x.label.slice(0, 34)}] ${x.done}/${x.of} exp ${x.expected.toFixed(1)}`).join('  '));
}
// how far the baseline shown (raw solver frequency) is from the GTO bot's real chance of the same choice
let n = 0, off = 0; const ex: string[] = [];
for (const id of ids) for (const h of pools[id]) for (const d of h.seen) if (d.freq && d.street !== 'preflop') { n++; const x = Math.abs(d.freq[d.c] - d.odds[BOTS.findIndex((b) => b.id === 'gto')]); if (x > 0.05) { off++; ex.push(`${id} ${d.street} solver ${d.freq[d.c].toFixed(2)} gtoBot ${d.odds[0].toFixed(2)}`); } }
console.log(`postflop choices ${n}, baseline off by more than 0.05: ${off}`, ex.slice(0, 6));
// notes at 20 hands: how often the GTO bot itself is 2+ off its baseline somewhere
let two = 0; for (let i = 0; i < 1000; i++) if (notes(sess('gto', 20)).some((x) => Math.abs(x.done - x.expected) >= 2)) two++;
console.log('GTO bot, 20 hands: some note 2 or more off', two / 10, '%');
