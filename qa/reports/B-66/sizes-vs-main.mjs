import { readdirSync, readFileSync } from 'fs'; import { gzipSync, brotliCompressSync } from 'zlib';
const dir = (d) => Object.fromEntries(readdirSync(d + '/assets').filter(f=>/\.(js|css)$/.test(f)).map(f => { const b = readFileSync(d+'/assets/'+f); const name = f.replace(/-[A-Za-z0-9_-]{8}\.(js|css)$/, '.$1'); return [name, [b.length/1024, gzipSync(b).length/1024, brotliCompressSync(b).length/1024]]; }));
const a = dir(process.argv[2]), b = dir(process.argv[3]);
let ta=[0,0,0], tb=[0,0,0];
for (const k of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) { const x=a[k]||[0,0,0], y=b[k]||[0,0,0]; x.forEach((v,i)=>ta[i]+=v); y.forEach((v,i)=>tb[i]+=v); if (Math.abs(y[1]-x[1])>0.005 || !a[k] || !b[k]) console.log(k.padEnd(28), x.map(v=>v.toFixed(2)).join('/'), '->', y.map(v=>v.toFixed(2)).join('/'), 'dgz', (y[1]-x[1]).toFixed(2)); }
console.log('TOTAL', ta.map(v=>v.toFixed(2)).join('/'), '->', tb.map(v=>v.toFixed(2)).join('/'), 'dgz', (tb[1]-ta[1]).toFixed(2));
