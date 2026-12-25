// Realism 1 cross-check: hand import (U-9), leak labels of a sound player, unnamed opponent, HU limp drill. npx vite-node qa/scripts/realism-cross-play.mts [seconds]
import { readFileSync, readdirSync } from 'node:fs';
import { nodeDeps, preflopOf } from '../../tests/playHelpers';
import { shippedTieMatrix } from '../../tests/helpers';
import { parseHandHistories, heroPreflopSpots } from '../../src/lib/handHistory';
import { planSpot } from '../../src/lib/hhAnalysis';
import { playHand, PlayView } from '../../src/lib/play/playHand';
import { candidates, newSession, addHiddenHand, evidence, missing } from '../../src/lib/play/hidden';
import { PLAY_SPOTS } from '../../src/lib/play/spots';
import { preflopReport } from '../../src/lib/preflopStudy';
import { usableReport, scorePreflop, pfdUnits, defaultPfdConfig, drawUnit, actionLabels } from '../../src/lib/drillPreflop';
import { dealPfd, pfdLevelConfig } from '../../src/lib/drillPreflopLevel';
import { pfdDecision } from '../../src/lib/drillPreflopHistory';
import { preflopRow, leakProfile, DIR_LABELS } from '../../src/lib/leaks';
import { preflopGameFromSettings } from '../../src/lib/preflopStudy';
import { defaultSettings } from '../../src/lib/tournament';
import { HAND_BY_LABEL, HAND_CLASSES } from '../../src/lib/hands';
import { rng } from '../../src/lib/cards';
const C = HAND_CLASSES.map((h) => h.combos.length);
console.log('== import');
const mk = (id: number, cards: string, acts: string) => `PokerStars Hand #25000000000${id}: Tournament #3500000002, $10+$1 USD Hold'em No Limit - Level XII (500/1000) - 2024/03/11 22:00:01 ET\nTable '3500000002 1' 6-max Seat #1 is the button\nSeat 1: Hero (40000 in chips)\nSeat 2: SBp (40000 in chips)\nSeat 3: BBp (40000 in chips)\nSeat 4: UTGp (40000 in chips)\nSeat 5: HJp (40000 in chips)\nSeat 6: COp (40000 in chips)\nBBp: posts the ante 1000\nSBp: posts small blind 500\nBBp: posts big blind 1000\n*** HOLE CARDS ***\nDealt to Hero [${cards}]\nUTGp: folds\nHJp: ${acts}\n*** SUMMARY ***\nTotal pot 5000 | Rake 0\n\n\n`;
const tx = mk(1, 'As 5s', "folds\nCOp: folds\nHero: raises 1200 to 2200\nSBp: folds\nBBp: raises 6800 to 9000\nHero: folds\nUncalled bet (6800) returned to BBp\nBBp collected 5900 from pot") + mk(2, 'Qs Qd', "calls 1000\nCOp: folds\nHero: raises 3000 to 4000\nSBp: folds\nBBp: folds\nHJp: folds\nUncalled bet (3000) returned to Hero\nHero collected 4500 from pot") + mk(3, 'Ks 7s', "folds\nCOp: raises 1000 to 2000\nHero: calls 2000\nSBp: folds\nBBp: folds\n*** FLOP *** [Kd 7h 2c]\nCOp: bets 2000\nHero: folds\nUncalled bet (2000) returned to COp\nCOp collected 6500 from pot");
{ const p: any = parseHandHistories(tx); console.log('hands', p.hands.length, 'errors', JSON.stringify(p.errors ?? p.skipped ?? []).slice(0, 300)); for (const h of p.hands) for (const s of heroPreflopSpots(h)) { const q: any = planSpot(h, s); console.log(`  ${s.position} ${s.action} raisesBefore ${s.raisesBefore} limps ${s.limpsBefore} -> ${q.model ?? 'CHƯA CHẤM: ' + q.reason}`, q.notes ?? ''); } }
console.log('fixtures', readdirSync('tests/fixtures/hh').join(' ')); { let n = 0; const why: Record<string, number> = {}; for (const f of readdirSync('tests/fixtures/hh')) { const p: any = parseHandHistories(readFileSync(`tests/fixtures/hh/${f}`, 'utf8')); for (const h of p.hands) for (const s of heroPreflopSpots(h)) { n++; const q: any = planSpot(h, s); const k = q.model ?? q.reason.slice(0, 50); why[k] = (why[k] ?? 0) + 1; } } console.log(n, 'decisions', why); }

console.log('== HU SB first in on the shipped grid (classic ante, 0.25bb in all): fold share and what limping loses');
for (const S of [15, 20, 40]) { const res = await preflopOf({ n: 2, stackBb: S, ante: { type: 'classic', amount: .125 }, openBb: 2.2, sbLimp: true } as any, 0); const r = preflopReport(res, { kind: 'rfi', hero: 0, opener: 0 } as any); const ci = r.actions.indexOf('call'); const f = HAND_CLASSES.map((_, h) => h).filter((h) => r.actions[r.best[h]] === 'fold'); const by: Record<string, number> = {}; for (const h of f) { const g = scorePreflop(r, h, ci).grade; by[g] = (by[g] ?? 0) + C[h]; } console.log(S, r.summary.map((s: any) => `${s.action} ${s.pct.toFixed(1)}%`).join(', '), '| fold-best hands, grade of limping (combos):', JSON.stringify(by), 'max loss', Math.max(...f.map((h) => -r.evVsFold[ci][h])).toFixed(2)); }

console.log('== a sound player in the preflop drill: solver answers, but flats 77-22/ATo-/KQs-type hands in the BB and in position never possible, opens suited connectors CO/BTN');
{ const s = defaultSettings(); const OPEN = new Set(['98s', '87s', '76s', '65s', '54s', '97s', '86s', 'T8s']), FLAT = new Set(['ATo', 'ATs', 'A9s', 'A8s', 'A9o', 'KQo', 'KJo', 'KQs', 'KJs', 'KTs', 'QJs', 'JTs', 'T9s', '99', '88', '77', '66', '55', '44']);
  for (const level of [2, 3] as const) { const c = pfdLevelConfig(defaultPfdConfig(), level); const units = pfdUnits(8, c, (b) => preflopGameFromSettings(s, b)); const r = rng(12); const rows: any[] = []; let dev = 0, bad = 0, heavy = 0; const N = 1500; let i = 0; const cache = new Map<string, any>();
    while (rows.length < N && i++ < 5000) { const u = drawUnit(units, new Set(), r, true); if (!u) break; if (!cache.has(u.key)) cache.set(u.key, usableReport(await preflopOf(preflopGameFromSettings(s, u.stackBb), u.node.opener), u.node)); const x = cache.get(u.key); if (!x) continue; const d = dealPfd(x.r, level, .6, level > 2, x.hard, r); const l = HAND_CLASSES[d.cls].label; let a = x.r.best[d.cls]; const pos = x.r.labels[u.node.hero];
      if (u.node.kind === 'rfi' && ['CO', 'BTN'].includes(pos) && OPEN.has(l) && u.stackBb >= 25) a = x.r.actions.indexOf('raise'); if (u.node.kind === 'vsRaise' && pos === 'BB' && FLAT.has(l) && x.r.actions.includes('call')) a = x.r.actions.indexOf('call');
      const sc = scorePreflop(x.r, d.cls, a); if (a !== x.r.best[d.cls]) { dev++; if (sc.grade !== 'best' && sc.grade !== 'correct') bad++; if (sc.grade === 'mistake' || sc.grade === 'blunder') heavy++; }
      rows.push(preflopRow(pfdDecision({ sessionId: 's', node: u.node, stackBb: u.stackBb, model: 'chipEV', settings: s, cls: d.cls, hard: d.hard, actions: x.r.actions, labels: actionLabels(x.r), title: '', score: sc, level }, new Date(1.7e12 + i * 1e4)))); }
    const nonBB = rows.filter((x) => x.kind === 'vsRaise' && x.position !== 'BB').length, later = rows.filter((x) => ['vs3bet', 'vs3betJam', 'vs4bet', 'vs4betJam', 'vs5bet'].includes(x.kind)); console.log('   non-BB facing an open', nonBB, 'later nodes', later.length, 'of which the 3-bettor is not the BB', later.filter((x) => (x.rec.spot.responder ?? x.rec.spot.hero) !== 7).length); console.log('level', level, rows.length, 'decisions, deviations', dev, 'graded below Ổn', bad, 'Sai/Sai nặng', heavy); for (const g of leakProfile(rows).slice(0, 4)) console.log('   LEAK', g.label, '|', g.dir && DIR_LABELS[g.dir], '| pos', g.position, '| n', g.stats.n ?? '', 'mistakes', g.mistakes, 'score', g.score.toFixed(3)); } }

console.log('== unnamed opponent: 20 hands on btn40, live solves capped, random-ish players');
const secs = +(process.argv[2] ?? 150), t0 = Date.now(); const spot = PLAY_SPOTS.find((x) => x.id === 'btn40')!; const stat: Record<string, any> = {};
let seed = 1; for (let round = 0; Date.now() - t0 < secs * 1000; round++) for (const style of ['aggressive', 'passive']) for (const b of candidates(spot, 'opener')) { if (Date.now() - t0 > secs * 1000) break; const rr = rng(1000 + seed);
  const choose = (v: PlayView) => { const o = v.ask!.options as any[]; const agg = o.findIndex((x) => x.kind === 'bet' || x.kind === 'raise'); const pas = o.findIndex((x) => x.kind === 'check' || x.kind === 'call'); const x = rr(); if (style === 'aggressive') return agg >= 0 && x < .55 ? agg : pas >= 0 && x < .93 ? pas : 0; return agg >= 0 && x < .12 ? agg : pas >= 0 && x < .85 ? pas : 0; };
  let s = { ...newSession(spot, 'opener', rr), bot: b.id }; const deps = nodeDeps(choose, { iterations: 40 }); for (let h = 0; h < 20; h++) s = addHiddenHand(s as any, await playHand(spot, true, seed++, deps, b)) as any; const e = evidence(s as any); const p = e.find((x) => x.bot.id === b.id)!.p; const k = `${style} ${b.id}`; const q = (stat[k] ??= { n: 0, top: 0, p: 0, steps: 0, miss: new Set() }); q.n++; q.top += e[0].bot.id === b.id ? 1 : 0; q.p += p; q.steps += s.steps.length; missing(s as any).forEach((m) => q.miss.add(m)); }
for (const [k, q] of Object.entries(stat)) console.log(k, 'sessions', q.n, 'right type on top', q.top, 'mean p', (q.p / q.n).toFixed(2), 'bot choices', (q.steps / q.n).toFixed(0), 'missing', [...q.miss].join());
void shippedTieMatrix; void HAND_BY_LABEL;
