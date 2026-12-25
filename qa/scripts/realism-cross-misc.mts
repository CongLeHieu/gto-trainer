// Realism 1 cross-check, the rest: U-8, U-13 and quick sanity samples (equity, evaluator, ICM, PKO, satellite, FGS, parser, bots, import).
// Run: npx vite-node qa/scripts/realism-cross-misc.mts [section]
import { readFileSync } from 'node:fs';
import { shippedTieMatrix } from '../../tests/helpers';
import { preflopService } from '../../src/lib/preflopService';
import { PREFLOP_GRID_ID } from '../../src/lib/preflopGridId';
import { preflopReport, limpNode } from '../../src/lib/preflopStudy';
import { solvePreflopOpener } from '../../src/lib/preflop';
import { solveMultiPushFold, gameFromSettings, bountyBb } from '../../src/lib/pushfoldMulti';
import { studyReport } from '../../src/lib/study';
import { HAND_BY_LABEL, HAND_CLASSES, parseRange, rangePercent } from '../../src/lib/hands';
import { calcEquity } from '../../src/lib/equity';
import { evaluate, categoryOf } from '../../src/lib/evaluator';
import { parseCards, rng } from '../../src/lib/cards';
import { icmReport, icmFinalEquity } from '../../src/lib/icm';
import { sitePreset, withEventType, withFieldSize, withStage, withTableSize, defaultSettings, paidCount } from '../../src/lib/tournament';
import { defaultDrillConfig, drillStageSettings, scoreDecision } from '../../src/lib/drill';
import { fieldSpot } from '../../src/lib/drillField';
import { generateDrillSpot } from '../../src/lib/drillSatellite';
import { handText } from '../../src/lib/play/review';
const only = process.argv[2]; const S = async (n: string, f: () => any) => { if (only && only !== n) return; console.log('\n== ' + n); const t = Date.now(); try { await f(); } catch (e) { console.log('ERR', (e as Error).stack?.slice(0, 500)); } console.log(`   [${(Date.now() - t) / 1000}s]`); };
const m = shippedTieMatrix(); const C = HAND_CLASSES.map((h) => h.combos.length); const H = (l: string) => HAND_BY_LABEL.get(l)!.index;
const dir = new URL(`../../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
const svc = preflopService({ m, fetchFile: async (n: string) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), 'utf8')), saveData: () => true, warn: () => undefined } as any);
const pct = (f: ArrayLike<number>) => { let s = 0; for (let h = 0; h < 169; h++) s += f[h] * C[h]; return +(100 * s / 1326).toFixed(1); };
const sum = (r: any) => r.summary.map((s: any) => `${s.action} ${s.pct.toFixed(1)}%`).join(', ');
const names = (hs: number[]) => hs.map((h) => HAND_CLASSES[h].label).join(' ');

await S('limp', () => {
  for (const [n, a] of [[2, 0.25], [2, 1], [8, 1]] as const) for (const St of [10, 15, 20, 40]) {
    const res = solvePreflopOpener(m, { n, stackBb: St, ante: { type: 'bb', amount: a }, openBb: 2.2, sbLimp: true } as any, n - 2, { target: 0.003 } as any);
    console.log(n + 'max', 'ante', a, St + 'bb SB:', sum(preflopReport(res, { kind: 'rfi', hero: n - 2, opener: n - 2 } as any)), '| BB vs limp:', sum(preflopReport(res, limpNode(n, 'vsLimp'))), '| BB vs raise:', res.vsRaise?.[n - 1] ? sum(preflopReport(res, { kind: 'vsRaise', hero: n - 1, opener: n - 2 } as any)) : '-');
  }
});
await S('U8depth', async () => {
  // push/fold (8-max chipEV, equal stacks) against the raise/shove/fold grid at 15 and 20bb
  for (const St of [10, 12, 15, 20]) {
    const g: any = { stacks: Array(8).fill(St), ante: { type: 'bb', amount: 1 }, mode: 'chipEV' }; const res = solveMultiPushFold(m, g, { evs: true });
    console.log(St + 'bb push/fold shove%:', res.labels.slice(0, 7).map((l, i) => `${l} ${pct(res.push[i])}`).join(' '), '| BB call vs UTG', pct(res.call[0][7]), 'LJ call vs UTG', pct(res.call[0][2]));
    if (St < 15) continue;
    for (const k of [0, 2, 4, 5, 6]) {
      const o = await svc.get({ n: 8, stackBb: St, ante: { type: 'bb', amount: 1 }, openBb: 2, sbLimp: k === 6 } as any, k); const r = preflopReport(o, { kind: 'rfi', hero: k, opener: k } as any); const j = r.actions.indexOf('allin');
      const teach: number[] = [], wrong: number[] = []; let tc = 0, wc = 0, all = 0;
      for (let h = 0; h < 169; h++) { const pf = res.evs!.push[k][h] - res.evs!.pushFold[k]; if (pf > 0.05) { all += C[h]; if (r.actions[r.best[h]] !== 'allin') { teach.push(h); tc += C[h]; } if (r.evVsFold[j][h] < -0.05) { wrong.push(h); wc += C[h]; } } }
      console.log(`   ${r.labels[k]} grid: ${sum(r)} || push/fold says shove by >0.05bb: ${(all / 13.26).toFixed(1)}%, of them grid prefers raise/limp/fold: ${(100 * tc / all).toFixed(0)}%, grid jam loses to fold by >0.05: ${(100 * wc / all).toFixed(0)}% ${names(wrong).slice(0, 110)}`);
    }
  }
});
await S('U8spot', () => {
  const base = defaultSettings(); console.log('default', base.eventType, base.fieldSize, 'open', JSON.stringify(base.open), 'ante', JSON.stringify(base.ante), 'left ITM', withStage(base, 'itm').playersLeft, 'paid', paidCount(base), 'avg', withStage(base, 'itm').avgStackBb);
  for (const [ev, pko] of [['pko', true], ['pko', false], ['freezeout', false]] as const) { const s: any = { ...withStage(withEventType(base, ev), 'itm'), stacks: Array(8).fill(18.5), buttonSeat: 1 };
    for (const mode of ['icm', 'chipEV'] as const) { const { game, errors } = gameFromSettings(s, { mode, stackSource: 'settings', uniformBb: 18.5, pko } as any); if (errors.length) { console.log(errors); continue; } const res = solveMultiPushFold(m, game, { evs: true }); const r = studyReport(m, game, res, { action: 'call', hero: 2, opener: 0 }, { bf: false }); const h = H('87o');
      console.log(ev, 'bounty', pko, mode, 'UTG shove', pct(res.push[0]), 'LJ call', pct(r.freq), '87o eq', r.equity[h].toFixed(3), 'need', r.breakEven.toFixed(3), 'fold loss', scoreDecision(r, h, 'fold').lossBb.toFixed(2), scoreDecision(r, h, 'fold').grade); } }
  // how many dealt spots are of that kind
  const rr = rng(5); for (const [nm, s0] of [['gg PKO', base], ['freezeout', withEventType(base, 'freezeout')]] as const) for (const stage of ['mid', 'bubble', 'itm', 'finalTable'] as const) { const c: any = { ...defaultDrillConfig(s0), stage, stacks: 'field', nodes: ['open', 'call'] }; const T: any = { call: 0, early12: 0, early15: 0, btnsb15: 0, open: 0, openBtnSb12: 0, openBtnSb15: 0 }; const N = 1500;
    for (let i = 0; i < N; i++) { const sp = fieldSpot(s0, c, drillStageSettings(s0, c), rr); const x = sp.candidates[0], st = sp.game.stacks, n = st.length; const eff = Math.min(st[x.opener], Math.max(...st.filter((_, p) => p > x.opener))); if (x.action === 'call') { T.call++; const e = Math.min(st[x.opener], st[x.hero]); void e; if (x.opener < n - 3 && eff > 12) T.early12++; if (x.opener < n - 3 && eff > 15) T.early15++; if (x.opener >= n - 3 && eff > 15) T.btnsb15++; } else { T.open++; if (eff > 12) T.openBtnSb12++; if (eff > 15) T.openBtnSb15++; } }
    console.log(nm, stage, `of ${N}:`, JSON.stringify(T)); }
});
await S('equity', () => {
  const q = (a: string, b: string, exp: string) => { const P = (x: string) => (/^[2-9TJQKA][cdhs]/.test(x) ? { cards: parseCards(x) as [number, number] } : { range: parseRange(x) }); const e = calcEquity([P(a), P(b)], [], [], 300000, 11); console.log(`${a} v ${b}: ${(100 * e.equity[0]).toFixed(2)} (ref ${exp})`); };
  q('AA', 'KK', '81.9'); q('AKs', 'QQ', '46.0'); q('AKo', 'QQ', '43.2'); q('72o', 'AA', '11.8-12'); q('JTs', '22', '54'); q('AKo', '76s', '58-59'); q('AhKh', '2c2d', '50'); q('87o', 'AA', '17-19');
  const any = HAND_CLASSES.map((h) => h.label).join(','); q('AA', any, '85.2'); q('72o', any, '34.6'); q('32o', any, '32.3'); q('AKs', any, '67.0');
  const three = calcEquity([{ range: parseRange('AA') }, { range: parseRange('KK') }, { range: parseRange('QQ') }], [], [], 300000, 3); console.log('AA/KK/QQ', three.equity.map((x) => (100 * x).toFixed(1)).join('/'), '(ref about 67/18/15)');
  const f = calcEquity([{ cards: parseCards('AhKh') as any }, { cards: parseCards('9c9d') as any }], parseCards('Qh7h2c'), [], 300000, 4); let w = 0, t = 0; const dead = new Set([...parseCards('AhKh9c9dQh7h2c')]); for (let a = 0; a < 52; a++) for (let b = a + 1; b < 52; b++) if (!dead.has(a) && !dead.has(b)) { t++; const x = evaluate([...parseCards('AhKhQh7h2c'), a, b]), y = evaluate([...parseCards('9c9dQh7h2c'), a, b]); w += x > y ? 1 : x === y ? .5 : 0; } console.log('AhKh v 9c9d on Qh7h2c MC', (100 * f.equity[0]).toFixed(2), 'enumerated', (100 * w / t).toFixed(2));
});
await S('evaluator', () => {
  const cnt: Record<string, number> = {}; const c = new Int32Array(5); for (let a = 0; a < 52; a++) for (let b = a + 1; b < 52; b++) for (let d = b + 1; d < 52; d++) for (let e = d + 1; e < 52; e++) for (let f = e + 1; f < 52; f++) { c[0] = a; c[1] = b; c[2] = d; c[3] = e; c[4] = f; const k = categoryOf(evaluate(c, 5)); cnt[k] = (cnt[k] ?? 0) + 1; } console.log(cnt, 'ref 1302540/1098240/123552/54912/10200/5108/3744/624/40');
  const r = rng(9); let bad = 0; for (let i = 0; i < 60000; i++) { const s = new Set<number>(); while (s.size < 7) s.add((r() * 52) | 0); const v = [...s]; let best = 0; for (let x = 0; x < 7; x++) for (let y = x + 1; y < 7; y++) best = Math.max(best, evaluate(v.filter((_, i2) => i2 !== x && i2 !== y))); if (best !== evaluate(v)) bad++; } console.log('7-card vs best of 21, mismatches', bad, 'of 60000');
  const t = (a: string, b: string) => Math.sign(evaluate(parseCards(a)) - evaluate(parseCards(b))); console.log('wheel<6high', t('Ah2d3c4s5h9cKd', '2d3c4s5h6cKdKh'), 'two trips FH', categoryOf(evaluate(parseCards('AhAdAcKsKhKd2c'))), 'steel wheel', categoryOf(evaluate(parseCards('Ah2h3h4h5hKdKc'))), '3 pairs kicker', t('AhAdKcKsQhQd2c', 'AhAdKcKsJhJd2c'));
  console.log('U-10 names:', handText(parseCards('KhQd QcQs5h5d2c'.replace(' ', ''))), '||', handText(parseCards('Kh5cQcQs5h8d2c')), '||', handText(parseCards('9h5cQcQs5h8d2c')), '||', handText(parseCards('3hAdKc3sQh7d2c')), '||', handText(parseCards('3dAh Kc3sJh7d2c'.replace(' ', ''))), '||', handText(parseCards('AhKh9h7h2hQdJc')), '||', handText(parseCards('AcQh9h7h2hKhJc')));
});
await S('icm', () => {
  const e = (s: number[], p: number[], f?: any) => icmReport({ stacks: s, payouts: p, others: f }).equity?.map((x: number) => x.toFixed(4)).join(' '); console.log('50/30/20, .5/.3/.2 ->', e([50, 30, 20], [.5, .3, .2]), '(hand: .3839 .3275 .2886)'); console.log('equal 4, 3 paid', e([10, 10, 10, 10], [.5, .3, .2]));
  const r: any = icmReport({ stacks: [10, 10, 10, 10], payouts: [.5, .3, .2] } as any); console.log('keys', Object.keys(r).join(), 'bf equal 4-left 3-paid', r.bf?.[0]?.[1] ?? r.bubbleFactors?.[0]?.[1]);
  console.log('satellite 3 seats, 4 left 20/20/20/2', e([20, 20, 20, 2], [1 / 3, 1 / 3, 1 / 3])); console.log('winner-take-all', e([50, 30, 20], [1])); void icmFinalEquity;
});
await S('pko', () => {
  for (const st of ['mid', 'bubble', 'itm', 'finalTable'] as const) { const s: any = withStage(defaultSettings(), st); console.log(st, 'left', s.playersLeft, 'avg', s.avgStackBb, '1x bounty bb', bountyBb(s)?.toFixed(1)); }
  // hand formula: pure chipEV, hero covers: 1x bounty on a 10bb shover
  const s: any = { ...withStage(defaultSettings(), 'mid'), stacks: [20, 10, 20, 20, 20, 20, 20, 10], buttonSeat: 1 }; for (const pko of [false, true]) for (const mode of ['chipEV', 'icm'] as const) { const { game, errors } = gameFromSettings(s, { mode, stackSource: 'settings', uniformBb: 10, pko } as any); if (errors.length) { console.log(errors); continue; } const res = solveMultiPushFold(m, game, { evs: true }); console.log('BTN 20 / SB 10 / BB 20, pko', pko, mode, 'bounty units', game.bounty?.units?.map((x) => x.toFixed(2)).join(), 'BTN push', pct(res.push[5]), 'SB(10) push', pct(res.push[6]), 'BB(20) call vs SB(10)', pct(res.call[6][7]), 'SB(10) call vs BTN(20)', pct(res.call[5][6]));
    if (pko && mode === 'chipEV') { const b = game.bounty!; const cash = b.units[6] * b.share * (1 - b.progressive) * b.buyIn, head = b.units[6] * b.share * b.progressive * b.buyIn; const r = studyReport(m, game, res, { action: 'call', hero: 7, opener: 6 }, { bf: false }); console.log('   bounty: cash', cash.toFixed(2), 'bb, to-head', head.toFixed(2), '-> break-even: call 9 to win', `11+cash+head/2 = ${(9 / (21 + cash + head / 2)).toFixed(3)}, cash only ${(9 / (21 + cash)).toFixed(3)}, app ${r.breakEven.toFixed(3)}`); } }
  const b0: any = defaultSettings().bounty; console.log('bounty cfg', JSON.stringify(b0), 'starting bounty in starting stacks (model):', (b0.share * (1 - b0.progressive / 2) / (1 - b0.share)).toFixed(2), 'cash only:', (b0.share * (1 - b0.progressive) / (1 - b0.share)).toFixed(2));
});
await S('satellite', () => {
  const base: any = withEventType(withFieldSize(defaultSettings(), 100), 'satellite'); console.log('seats', paidCount(base), 'bubble left', withStage(base, 'bubble').playersLeft, 'avg', withStage(base, 'bubble').avgStackBb);
  const s: any = { ...withStage(base, 'bubble'), stacks: [25, 12, 8, 30, 20, 3, 18, 2], buttonSeat: 1 }; const { game, errors } = gameFromSettings(s, { mode: 'icm', stackSource: 'settings', uniformBb: 10, pko: false } as any); console.log(errors, game.stacks.join('/')); const res = solveMultiPushFold(m, game, { evs: true }); console.log('push', res.labels.map((l, i) => `${l}(${game.stacks[i]}) ${pct(res.push[i])}`).join(' ')); const st = game.stacks; for (let k = 0; k < 6; k++) for (let j = k + 1; j < 8; j++) if (res.push[k].some((x) => x > .5)) { const r = studyReport(m, game, res, { action: 'call', hero: j, opener: k }, { bf: false }); if (st[k] >= 18 && st[j] >= 18) console.log(`  ${res.labels[j]}(${st[j]}) vs ${res.labels[k]}(${st[k]}) call ${pct(r.freq)}% AA ${r.freq[H('AA')].toFixed(2)} need ${r.breakEven.toFixed(2)}`); }
  const r = rng(4); let T = 0, deep = 0; for (let i = 0; i < 500; i++) { const c: any = { ...defaultDrillConfig(base), stage: 'bubble', stacks: 'field' }; const sp = generateDrillSpot(base, c, r); T++; const x = sp.candidates[0]; if (x.action === 'call' && x.opener < sp.game.stacks.length - 3 && sp.game.stacks[x.opener] > 12) deep++; } console.log('spots', T, 'early shove >12bb', deep);
});
await S('fgs', () => {
  const pay = [.5, .3, .2]; for (const stacks of [[12, 6, 2.5, 9], [2, 10, 10, 10]]) for (const fgs of [0, 1, 2]) { const g: any = { stacks, ante: { type: 'bb', amount: 1 }, mode: 'icm', payouts: pay, field: [], fgs }; const t = Date.now(); const res = solveMultiPushFold(m, g, { maxIterations: 300 }); console.log(stacks.join('/'), 'fgs', fgs, 'push', res.push.slice(0, 3).map((x) => pct(x)).join('/'), 'BB call vs each', [0, 1, 2].map((k) => pct(res.call[k][3])).join('/'), Date.now() - t + 'ms'); }
});
await S('parser', () => {
  for (const t of ['22+', 'A2s+', 'KTo+', '55-88', 'TT-77', 'A5s-A2s', 'AK', 'AT+', 'A2+', 'KQs+', 'T9s-65s', '76s+', '87s-54s', 'AKs:0.5', 'AhKh', 'ATo-AJo', '10 10', 'JJ+ AK', 'random', '20%', 'A5s-A2s,K9s+', 'QJ+', 'AK-AT']) { try { console.log(t, '->', rangePercent(parseRange(t)).toFixed(2) + '%'); } catch (e) { console.log(t, '-> LỖI:', (e as Error).message); } }
});
