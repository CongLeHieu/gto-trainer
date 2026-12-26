// BB behind an open and a call, all openers and callers of the shipped 8-max grid: how the drill grades the standard plays
// (squeezing AA / KK / QQ / AK small; calling with small pairs and suited connectors), next to the BB against the same open alone.
// npx vite-node qa/scripts/pfd-overcall.mts
import { readFileSync } from 'node:fs';
import { m, BB_ANTE, idx } from '../../tests/helpers';
import { decodeOpener, evaluateDecoded, preflopGridRef, remapOpenerResult, PREFLOP_GRID_FINGERPRINT } from '../../src/lib/preflopGrid';
import { callNode, preflopReport } from '../../src/lib/preflopStudy';
import { scorePreflop, dealable, usableReport } from '../../src/lib/drillPreflop';
const n = 8, L = ['UTG', 'UTG+1', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'];
for (const S of [15, 25, 40, 60]) for (let k = 0; k < 6; k++) {
  const game = { n, stackBb: S, ante: { ...BB_ANTE }, openBb: 2 }, ref = preflopGridRef(game, k)!;
  const file = JSON.parse(readFileSync(new URL(`../../public/preflop/72c0d168d8/${ref.file}.json`, import.meta.url), 'utf8'));
  const res = remapOpenerResult(evaluateDecoded(m, decodeOpener(file, ref.kFile, PREFLOP_GRID_FINGERPRINT)), n);
  const line = (name: string, node: never) => {
    const r = preflopReport(res, node), used = usableReport(res, node) !== null;
    const g = (h: string, a: string) => { const i = idx(h), x = r.actions.indexOf(a as never); if (x < 0) return `${h} -`; const s = scorePreflop(r, i, x); return `${h}${dealable(r, i) ? '' : '*'} ${s.lossBb.toFixed(2)}${s.grade === 'mistake' ? ' SAI' : s.grade === 'blunder' ? ' NANG' : ''}`; };
    const f = r.summary.map((x) => `${x.action} ${x.pct.toFixed(0)}`).join(' ');
    console.log(`${S} ${name.padEnd(14)}${used ? 'drill' : '     '} ${f} | raise: ${['AA', 'KK', 'QQ', 'AKs', 'AKo'].map((h) => g(h, 'raise')).join(', ')} | call: ${['22', '55', '54s', '76s', '98s', 'K7s', 'A2s', 'JTo'].map((h) => g(h, 'call')).join(', ')}`);
  };
  line(`BB v ${L[k]}`, { kind: 'vsRaise', hero: 7, opener: k } as never);
  for (const c of [k + 1, 5, 6]) if (c > k && !(c === 5 && k + 1 === 5) && !(c === 6 && k === 5)) line(`${L[k]}+${L[c]}`, callNode('vsCall', k, c, 7) as never);
  if (k === 5) line('BTN+SB', callNode('vsCall', 5, 6, 7) as never);
}
