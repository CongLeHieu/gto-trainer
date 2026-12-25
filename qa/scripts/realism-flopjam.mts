// The player jams the flop in the lines where the solved flop has no all-in: how often the bot calls (realism round 3).
import { nodeDeps } from '../../tests/playHelpers';
import { playHand, PlayView } from '../../src/lib/play/playHand';
import { BOTS } from '../../src/lib/play/bots';
import { PLAY_SPOTS } from '../../src/lib/play/spots';
for (const [spot, ip] of [['btn40', true], ['btn40', false], ['co30', true], ['btn20', true], ['btn20', false]] as const) {
  const n: Record<string, number> = {}; let hands = 0, net = 0, pots = 0, jam = 0; const t0 = Date.now(), stop = new Error('stop');
  for (let seed = 1; Date.now() - t0 < 12000 && hands < 400; seed++) {
    let last: PlayView | null = null, done = false;
    const deps = nodeDeps((v) => {
      const o = v.ask!.options, f = (k: string) => o.findIndex((x) => x.kind === k);
      if (v.street === 'preflop') { if (v.bet.bot > 5) throw stop; return ip ? f('raise') : f('call'); }
      if (!ip && f('check') >= 0) return f('check'); // check-raise line
      if (v.street !== 'flop' || !v.ask!.size || f('allin') >= 0 || (ip && f('call') >= 0)) throw stop;
      done = true; pots += v.pot; jam += v.ask!.size.max; return { to: v.ask!.size.max };
    }, { iterations: 10 });
    const show = deps.show; deps.show = (v) => { last = v; show(v); };
    try { const v = await playHand(PLAY_SPOTS.find((s) => s.id === spot)!, ip, seed, deps, BOTS[0]); if (!done) continue; const d = v.log.filter((x) => x.street === 'flop' && x.who === 'bot').pop()!; const k = d.options[d.chosen].kind; n[k] = (n[k] ?? 0) + 1; hands++; net += v.result!.net; } catch (e) { if (e !== stop) throw e; }
  }
  const pot = pots / hands, j = jam / hands;
  console.log(`${spot} ${ip ? 'jam as the opener after a check' : 'check-raise jam in the BB'}: ${hands} hands, jam ${j.toFixed(1)} into ${pot.toFixed(1)}:`, Object.entries(n).map(([k, x]) => `${k} ${Math.round(100 * x / hands)}%`).join(', '));
}
