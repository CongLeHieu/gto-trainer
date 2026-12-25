// How the bot answers sizes the player types, and which of them are graded (realism round 3).
// npx vite-node qa/scripts/realism-ownsize.mts [secondsPerPart=60]
import { nodeDeps } from '../../tests/playHelpers';
import { playHand, PlayView, Choice } from '../../src/lib/play/playHand';
import { BOTS } from '../../src/lib/play/bots';
import { PLAY_SPOTS } from '../../src/lib/play/spots';
const secs = +(process.argv[2] ?? 60), gto = BOTS[0], spot = PLAY_SPOTS[0];
const passive = (v: PlayView): Choice => { const o = v.ask!.options; const i = o.findIndex((x) => x.kind === 'check' || x.kind === 'call'); return i >= 0 ? i : 1; };
// Part 1: the player calls the open in the BB and leads the flop with a fixed share of the pot.
console.log('flop lead of x pot as BB, btn40, GTO bot: answers');
for (const f of [0.17, 0.33, 0.75, 1.3, 2, 4, 6.2]) {
  const n: Record<string, number> = {}; let hands = 0; const t0 = Date.now();
  for (let seed = 1; Date.now() - t0 < secs * 1000 / 7 && hands < 400; seed++) {
    let done = false;
    const stop = new Error('stop');
    let last: PlayView | null = null;
    const deps = nodeDeps((v) => {
      if (v.street === 'preflop') { if (v.bet.bot > 5) throw stop; return passive(v); }
      if (v.street === 'flop' && !done) { done = true; return { to: Math.min(v.ask!.size!.max, Math.max(1, Math.round(10 * f * v.pot) / 10)) }; }
      throw stop;
    }, { iterations: 10 });
    const show = deps.show; deps.show = (v) => { last = v; show(v); if (done && v.log.some((d) => d.street === 'flop' && d.who === 'bot')) throw stop; };
    try { await playHand(spot, false, seed, deps, gto); } catch (e) { if (e !== stop) throw e; }
    const d = (last as PlayView | null)?.log.find((x) => x.street === 'flop' && x.who === 'bot');
    if (d) { hands++; const k = d.options[d.chosen].kind; n[k] = (n[k] ?? 0) + 1; }
  }
  console.log(`  ${f} pot: ${hands} hands`, Object.entries(n).map(([k, x]) => `${k} ${Math.round(100 * x / hands)}%`).join(', '), `| break-even fold share ${Math.round(100 * f / (1 + f))}%`);
}
// Part 2: turn and river sizes, share of stack, graded or not.
const out = new Map<string, { n: number; no: number; eg: string }>();
const t1 = Date.now();
let k = 0;
for (let seed = 1000; Date.now() - t1 < secs * 1000; seed++) {
  const s = PLAY_SPOTS[seed % PLAY_SPOTS.length]; let x = seed;
  const rnd = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
  const typed: { i: number; key: string; eg: string }[] = [];
  const deps = nodeDeps((v) => {
    const z = v.ask!.size;
    if ((v.street === 'turn' || v.street === 'river') && z && rnd() < 0.7) {
      const q = 0.1 + 0.85 * rnd(), to = Math.max(z.min, Math.round(10 * q * z.max) / 10);
      const share = to / z.max; typed.push({ i: v.log.length, key: `${v.street} ${z.kind}${z.kind === 'raise' && v.bet.hero > 0 ? ' (re-raise)' : ''} ${share < 0.4 ? '<40' : share < 0.6 ? '40-60' : share < 0.8 ? '60-80' : share < 0.95 ? '80-95' : '95+'}% of stack`, eg: `${s.id} seed ${seed}: ${to} of ${z.max.toFixed(1)}, pot ${v.pot.toFixed(1)}` });
      return { to: Math.min(to, z.max) };
    }
    return passive(v);
  }, { iterations: 60 });
  const v = await playHand(s, seed % 2 === 0, seed, deps, gto);
  for (const t of typed) { k++; const d = v.log[t.i], e = out.get(t.key) ?? { n: 0, no: 0, eg: '' }; e.n++; if (d.noGrade === 'size') { e.no++; e.eg ||= t.eg; } out.set(t.key, e); }
}
console.log(`typed turn / river sizes: ${k}`);
for (const [key, e] of [...out].sort()) console.log(`  ${key}: ${e.no}/${e.n} not graded as "size" ${e.eg}`);
