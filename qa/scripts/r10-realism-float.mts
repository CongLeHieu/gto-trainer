// Floater in the BB or SB at 40bb heads-up: the hero bets the flop and the turn; what the bot does on the turn with air (equity < 0.4) and with the rest. npx vite-node qa/scripts/r10-realism-float.mts <seconds>
import { playHand } from '../../src/lib/play/playHand';
import { botOf } from '../../src/lib/play/bots';
import { HU_SPOTS } from '../../src/lib/play/spots';
import { nodeDeps } from '../../tests/playHelpers';
const t0 = Date.now(), n: Record<string, number> = {}, spot = HU_SPOTS[0]; let hands = 0;
for (let seed = 1; Date.now() - t0 < 1000 * +process.argv[2]; seed++) {
  const v = await playHand(spot, seed % 2 === 0, seed, { ...nodeDeps(async (x: any) => { const o = x.ask.options, k = (w: string) => o.findIndex((y: any) => y.kind === w); return x.ask.street === 'preflop' ? (k('call') >= 0 ? k('call') : k('check') >= 0 ? k('check') : k('raise')) : x.ask.street !== 'river' && k('bet') >= 0 ? k('bet') : 0; }, { iterations: 30 }) } as any, botOf('floater')).catch((e) => { console.log(e.message); return null; });
  hands++; const t = v?.log ?? [], i = t.findIndex((d) => d.street === 'turn' && d.who === 'hero' && d.options[d.chosen].kind === 'bet'), b = t[i + 1];
  if (i >= 0 && b?.who === 'bot') { const g = (b.equity ?? 0) < 0.4 ? 'air' : 'rest', f = b.played ?? b.freq; n[g] = (n[g] ?? 0) + 1; b.options.forEach((o, k) => { const key = `${g} ${o.kind}`; n[key] = (n[key] ?? 0) + (f?.[k] ?? 0); }); }
}
console.log(hands, n);
