// turn/river: hero bets, bot raises, hero re-raises small: graded?
import { nodeDeps } from '../../tests/playHelpers';
import { playHand } from '../../src/lib/play/playHand';
import { BOTS } from '../../src/lib/play/bots';
import { PLAY_SPOTS } from '../../src/lib/play/spots';
const t0 = Date.now(); let n = 0, no = 0; const byStreet: any = {};
for (let seed = 5000; Date.now() - t0 < 100000; seed++) {
  let at = -1, eg = '';
  const deps = nodeDeps((v) => { const o = v.ask!.options, f = (k: string) => o.findIndex((x) => x.kind === k);
    if (v.street !== 'preflop' && v.street !== 'flop') {
      if (f('call') >= 0 && v.bet.hero > 0 && v.ask!.size) { at = v.log.length; eg = `${v.spot.id} seed ${seed} ${v.street}: to ${v.ask!.size.min} of ${v.ask!.size.max.toFixed(1)}, pot ${v.pot.toFixed(1)}`; return { to: v.ask!.size.min }; }
      if (f('bet') >= 0) return f('bet'); }
    return Math.max(f('check'), f('call'), 0) || (f('raise') >= 0 && v.street === 'preflop' ? f('raise') : 0); }, { iterations: 60 });
  const v = await playHand(PLAY_SPOTS[seed % 3], true, seed, deps, BOTS[0]);
  if (at >= 0) { n++; const d = v.log[at]; byStreet[d.street] ??= [0, 0, '']; byStreet[d.street][0]++; if (d.noGrade === 'size') { no++; byStreet[d.street][1]++; byStreet[d.street][2] ||= eg; } }
}
console.log(n, 'small re-raises on turn/river,', no, 'not graded as size', JSON.stringify(byStreet));
