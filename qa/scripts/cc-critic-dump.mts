// Usage: A='<n> <kind> <stacks,> <k,> <j,|-> [c] [open]' npx vite-node qa/scripts/cc-critic-dump.mts
import { sub, nodeOf, preflopReport, usableReport, pct, rng, LAB } from './cc-critic-lib.mts';
const [n0, kind, ss, ks, js = '-', c0 = '-', o = '2'] = process.env.A!.split(' '); const n = +n0;
for (const s of ss.split(',').map(Number)) for (const k of ks.split(',').map(Number)) { const res = await sub(n, s, k, +o);
  for (const j of js === '-' ? [n - 1] : js.split(',').map(Number)) { if (kind !== 'rfi' && j <= k) continue; const node = nodeOf(kind as any, k, j, c0 === '-' ? undefined : +c0);
    let r: any; try { r = preflopReport(res, node, res.equities); } catch (e) { console.log(s, k, j, 'none', (e as Error).message); continue; }
    const L = LAB[n]; console.log(`\n## ${s}bb ${kind} opener ${L[k]} other ${L[j]}${c0 !== '-' ? ' caller ' + L[+c0] : ''} dealt=${!!usableReport(res, node, res.equities)} reach=${(100 * r.reachFreq).toFixed(1)}% rare=${r.rare} narrow=${r.narrow}`);
    r.actions.forEach((a: string, i: number) => { const f = (h: number) => (r.reach && r.reach[h] < 0.02 ? 0 : r.freq[i][h]); console.log(`${a} ${pct(r.freq[i], r.reach).toFixed(1)}%` + (a === 'fold' && !r.reach ? '' : ': ' + rng(f))); }); } }
