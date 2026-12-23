import fs from 'node:fs';
const a = JSON.parse(fs.readFileSync(process.argv[2])), b = JSON.parse(fs.readFileSync(process.argv[3]));
const stats = {};
const walk = (x, y, path) => {
  if (typeof x === 'number' && typeof y === 'number') { const d = Math.abs(x - y); const top = path.split('.').slice(0, 3).join('.'); stats[top] = Math.max(stats[top] ?? 0, d); return; }
  if (x && typeof x === 'object' && y && typeof y === 'object') { const ks = new Set([...Object.keys(x), ...Object.keys(y)]); for (const k of ks) { if (!(k in x) || !(k in y)) { stats[path + '.' + k + ' (missing in ' + (k in x ? 'B' : 'A') + ')'] = 'X'; continue; } walk(x[k], y[k], path + '.' + k); } return; }
  if (x !== y) stats[path] = `${x} vs ${y}`;
};
walk(a, b, '');
for (const [k, v] of Object.entries(stats)) if (v !== 0) console.log(k, v);
