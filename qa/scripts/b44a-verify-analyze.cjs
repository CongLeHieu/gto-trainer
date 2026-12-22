// QA B-44a verify: summarise a b44a-verify-explore JSONL log. Usage: node b44a-verify-analyze.cjs file
const lines = require('fs').readFileSync(process.argv[2], 'utf8').split('\n').filter((l) => l.startsWith('{')).map(JSON.parse);
const c = { total: lines.length, report: 0, rare: 0, missing: 0, empty: 0, followOk: 0, followBad: [], heroMismatch: [], noflatLater: 0, awayWithBars: 0, awayStates: 0, kinds: {} };
for (const s of lines) {
  const k = `${s.kind}|${s.missing ? 'missing' : s.rare ? 'rare' : s.cells === 169 ? 'report' : 'empty'}`;
  c.kinds[k] = (c.kinds[k] || 0) + 1;
  if (s.missing) {
    c.missing++;
    const f = s.follow;
    if (f && !f.missing && (f.cells === 169 || f.rare) && f.fHero === s.h) c.followOk++;
    else c.followBad.push({ t: s.t, S: s.S, kind: s.kind, h: s.h, v: s.v, missing: s.missing, f });
  } else if (s.rare) c.rare++; else if (s.cells === 169) c.report++; else c.empty++;
  if (!s.missing && (s.shownHero !== s.h || s.shownV !== s.v)) c.heroMismatch.push({ t: s.t, S: s.S, kind: s.kind, h: s.h, v: s.v, sh: s.shownHero, sv: s.shownV });
  if (!s.missing && s.title && (!s.title.includes(s.h) || !s.title.includes(s.v))) c.heroMismatch.push({ titleMismatch: s.title, h: s.h, v: s.v });
  if (s.noflatLater) c.noflatLater++;
  if (s.away) c.awayStates++;
  if (s.awayBars) c.awayWithBars++;
}
console.log(JSON.stringify({ ...c, followBad: c.followBad.slice(0, 8), followBadN: c.followBad.length, heroMismatch: c.heroMismatch.slice(0, 8), heroMismatchN: c.heroMismatch.length }, null, 1));
