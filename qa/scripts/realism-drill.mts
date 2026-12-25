// Realism review 1 (poker-critic): full tournament runs + sampled drill spots checked as real poker situations.
// node node_modules/vite-node/dist/cli.mjs qa/scripts/realism-drill.mts run|spots|pre
import { readFileSync } from 'node:fs';
import { shippedTieMatrix } from '../../tests/helpers';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { studyReport } from '../../src/lib/study';
import { dealPlan, defaultRunConfig, finishHand, heroTurn, playersLeft, resolveHand, startRun, RunConfig, prizeOf } from '../../src/lib/tourneyRun';
import { sitePreset, withEventType, withFieldSize, withTableSize, defaultSettings, paidCount } from '../../src/lib/tournament';
import { defaultDrillConfig, drillStageSettings, generateSpot, DRILL_STAGES } from '../../src/lib/drill';
import { fieldSpot } from '../../src/lib/drillField';
import { HAND_CLASSES } from '../../src/lib/hands';
import { evaluate } from '../../src/lib/evaluator';
import { rng } from '../../src/lib/cards';
const mode = process.argv[2] ?? 'run';
const m = shippedTieMatrix();
if (mode === 'run') {
  const cases: [number, number, RunConfig['start'], number, RunConfig['speed'], number][] = [
    [200, 8, 'nearBubble', 15, 'regular', 1], [200, 8, 'nearBubble', 15, 'turbo', 2], [200, 6, 'bubble', 10, 'turbo', 3], [100, 8, 'nearBubble', 20, 'regular', 4],
    [200, 8, 'finalTable', 15, 'turbo', 5], [200, 8, 'finalTable', 15, 'regular', 6], [45, 9, 'mid', 15, 'hyper', 7], [100, 6, 'ftBubble', 15, 'turbo', 8]];
  const T: Record<string, number> = {}; const add = (k: string, x = 1) => { T[k] = (T[k] ?? 0) + x; };
  const ex: Record<string, string[]> = {}; const eg = (k: string, s: string) => { (ex[k] ??= []).length < 4 && ex[k].push(s); };
  for (const [field, size, start, avg, speed, seed] of cases) {
    const base = withTableSize(withEventType(withFieldSize(sitePreset('gg'), field), 'freezeout'), size as never);
    let st = startRun(base, { ...defaultRunConfig(base), start, avgBb: avg, model: 'chipEV', speed }, seed);
    const places: number[] = []; let prevBB = -1, prevSB = -1, prevIds: number[] = []; const heroR = rng(seed + 99);
    while (!st.finish) {
      const plan = dealPlan(st); const id = (p: number) => st.seats[plan.seat[p]]!.id; const n = plan.stacks.length; const h = plan.heroPos; const tag = `case${seed}#${plan.no}`;
      add('hands');
      // cards
      if (new Set([...plan.cards.flat(), ...plan.board]).size !== 2 * n + 5) add('BAD dup');
      // chips
      const sum = st.seats.reduce((a, s) => a + (s?.chips ?? 0), 0) + st.fieldChips; if (Math.abs(sum - st.total) > 1e-6) add('BAD chips');
      // blinds
      const ids = plan.seat.map((_, p) => id(p));
      if (prevBB >= 0) {
        if (id(n - 1) === prevBB && n > 1) add('BB twice in a row');
        if (ids.includes(prevBB) && id(n - 2) !== prevBB && n > 2) { add('last BB does not post SB'); eg('noSB', `${tag} n=${n} prevBB now ${plan.labels[ids.indexOf(prevBB)]}`); }
      }
      prevBB = id(n - 1); prevSB = id(n - 2); prevIds = ids;
      if (plan.stacks.some((x) => x < 1)) add('hands with a stack <1bb');
      const res = solveMultiPushFold(m, plan.game, { evs: true, maxIterations: 200, target: 0.005 });
      const first = resolveHand(plan, res); let done = first; let why = '', asked = false;
      if (first.stop) {
        const rep = studyReport(m, plan.game, res, first.stop, { bf: false });
        const t = heroTurn(plan, first.stop, rep, true);
        add('hero nodes');
        if (t.ask) { asked = true; add('asked'); done = resolveHand(plan, res, plan.u[h] < rep.freq[plan.cls[h]] ? 'play' : 'fold'); }
        else { why = t.why; add('auto: ' + why.slice(0, 40)); done = resolveHand(plan, res, t.act); if (t.act === 'play') { add('AUTO ALL-IN for hero: ' + why.slice(0, 30)); eg('autoallin', `${tag} ${plan.labels[h]} ${plan.stacks[h].toFixed(1)}bb ${HAND_CLASSES[plan.cls[h]].label} ${first.stop.action} (${why.slice(0, 40)})`); } }
      }
      if (done.stop) throw 1;
      const { shover, caller } = done;
      // hero behind a shove + call: never asked
      if (shover !== null && caller !== null && h > caller) {
        add('hero behind shove+call, never asked'); const l = HAND_CLASSES[plan.cls[h]].label;
        if (['AA', 'KK', 'QQ', 'AKs', 'AKo', 'JJ'].includes(l)) { add('  ... with JJ+/AK'); eg('premium', `${tag} ${plan.labels[h]} ${plan.stacks[h].toFixed(1)}bb ${l}, ${plan.labels[shover]} shove, ${plan.labels[caller]} call`); }
      }
      // blind all-in out without showdown
      if (shover !== null && caller !== null) for (const p of [n - 2, n - 1]) if (p !== shover && p !== caller && plan.stacks[p] > 1e-9 && done.final[p] <= 1e-9) {
        add('blind all-in busts with no showdown'); const me = evaluate([...plan.cards[p], ...plan.board]); const top = Math.max(evaluate([...plan.cards[shover], ...plan.board]), evaluate([...plan.cards[caller], ...plan.board]));
        if (me > top) add('  ... and he had the best hand'); eg('blindbust', `${tag} ${plan.labels[p]}${p === h ? '(HERO)' : ''} ${plan.stacks[p].toFixed(2)}bb`); }
      // blind all-in, folded before (short BB: fold to SB who folds) etc
      const deepShove = shover !== null && shover !== h && plan.stacks[shover] > 25; if (deepShove) { add('villain shoves >25bb'); if (shover! < n - 3) add('  ...from UTG-CO'); eg('deep', `${tag} ${plan.labels[shover!]} ${plan.stacks[shover!].toFixed(0)}bb ${HAND_CLASSES[plan.cls[shover!]].label}`); }
      const beforeLeft = playersLeft(st), bb0 = st.bb, lvl = st.level; const wasIn = shover === h || caller === h;
      st = finishHand(st, plan, done, {});
      if (st.finish && !st.finish.won) add(asked ? 'bust: asked' : `bust: not asked (${why.slice(0, 30) || (wasIn ? 'forced' : 'other')})`);
      if (st.level > lvl) { add('levels'); const r = st.bb / bb0; add('sumRatio', r); if (r > 1.5) add('level jump >1.5x'); T.maxRatio = Math.max(T.maxRatio ?? 0, r); }
      void beforeLeft; void heroR; void places; void prevSB; void prevIds;
    }
    console.log(`case${seed} field ${field} ${size}max ${start} ${avg}bb ${speed}: hands ${st.no} lvl ${st.level + 1} bb x${st.bb.toFixed(1)} place ${st.finish.place} prize ${st.finish.prize.toFixed(2)} ok=${st.finish.prize === prizeOf(st, st.finish.place)} left ${playersLeft(st)} paid ${paidCount(st.settings)}`);
  }
  console.log(T); console.log(ex);
}
if (mode === 'spots') {
  const r = rng(7); const s0 = defaultSettings();
  for (const [nm, s] of [['gg default', s0], ['45 field 9max', withTableSize(withFieldSize(withEventType(s0, 'freezeout'), 45), 9)], ['sng9', withTableSize(withEventType(s0, 'sng'), 9)], ['HU', withTableSize(withEventType(s0, 'freezeout'), 2)]] as const) for (const stage of DRILL_STAGES) {
    const c = { ...defaultDrillConfig(s), stage, tableSize: s.tableSize, stacks: 'field' as const }; const seats: Record<number, number> = {}; const lefts: number[] = []; let odd = 0, tiny = 0, sm = 0, k = 0, err = ''; let excl = '';
    for (let i = 0; i < 300; i++) { try {
      const sp = fieldSpot(s, c, drillStageSettings(s, c), r); const g = sp.game; k++; seats[g.stacks.length] = (seats[g.stacks.length] ?? 0) + 1; lefts.push(sp.settings.playersLeft); sm += g.stacks.reduce((a, b) => a + b, 0) / g.stacks.length;
      if (sp.settings.playersLeft < g.stacks.length) odd++; if (Math.min(...g.stacks) < 2) tiny++; if (!excl) excl = g.stacks.join('/') + ' ' + sp.labels[sp.candidates[0].opener] + '>' + sp.labels[sp.candidates[0].hero];
    } catch (e) { err = (e as Error).message; } }
    console.log(nm, stage, 'ok', k, 'seats', JSON.stringify(seats), 'left', Math.min(...lefts), Math.max(...lefts), '/', s.fieldSize, 'paid', paidCount(s), 'avg', (sm / k).toFixed(1), 'preset', drillStageSettings(s, c).avgStackBb, 'odd', odd, tiny, excl, err);
    void generateSpot;
  }
}
if (mode === 'pre') {
  const { pfdUnits, defaultPfdConfig, usableReport, pfdSizes, pfdPrompt, pfdNotes, actionLabels, seatStates, dealPreflop } = await import('../../src/lib/drillPreflop');
  const { pfdLevelConfig } = await import('../../src/lib/drillPreflopLevel');
  const { preflopService } = await import('../../src/lib/preflopService'); const { PREFLOP_GRID_ID } = await import('../../src/lib/preflopGridId'); const { preflopGameFromSettings } = await import('../../src/lib/preflopStudy'); const { positionLabels } = await import('../../src/lib/chips');
  const dir = new URL(`../../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
  const svc = preflopService({ m, fetchFile: async (n: string) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), 'utf8')), saveData: () => true, warn: () => undefined });
  const s = defaultSettings(); const r = rng(3); const n = 8; const gameAt = (b: number) => preflopGameFromSettings(s, b); const L = positionLabels(n);
  const units = pfdUnits(n, pfdLevelConfig(defaultPfdConfig(), 4), gameAt); const seen: Record<string, number> = {}; const acts: Record<string, number> = {}; const jam: Record<string, string[]> = {};
  for (const u of units) {
    const res = await svc.get(gameAt(u.stackBb), u.node.opener); const x = usableReport(res, u.node, res.equities); if (!x) continue;
    const z = pfdSizes(res, u.node); const lab = actionLabels(x.r); const key = `${u.node.kind}${u.node.kind === 'vsRaise' ? (u.node.hero === n - 1 ? ' BB' : u.node.hero === n - 2 ? ' SB' : ' nonblind') : ''}`;
    const a = `${key} ${u.stackBb}bb: ${lab.map((t) => t.replace(/ .*/, '')).join('/')}`; acts[a] = (acts[a] ?? 0) + 1;
    // raise legality
    const raise = x.r.actions.indexOf('raise'); if (raise >= 0) { const to = x.r.sizes[raise]; const last = u.node.kind === 'vsRaise' ? z.open : u.node.kind === 'vs3bet' ? z.threeBet : u.node.kind === 'vs4bet' ? z.fourBet : 1; const inc = u.node.kind === 'vsRaise' ? z.open - 1 : u.node.kind === 'vs3bet' ? z.threeBet - z.open : u.node.kind === 'vs4bet' ? z.fourBet - z.threeBet : 1; if (to < last + inc - 1e-9 || to >= u.stackBb) (jam.illegal ??= []).push(`${key} ${u.stackBb} to ${to} last ${last}`); }
    if ((seen[key] = (seen[key] ?? 0) + 1) <= 2) { const d = dealPreflop(x.r, 0.6, r, x.hard); console.log(`[${key} ${u.stackBb}bb]`, pfdPrompt(n, u.node, z, u.stackBb), '|', HAND_CLASSES[d.cls].label, '|', lab.join(' / '), '|', seatStates(n, u.node, z).map((t, p) => `${L[p]}:${t.text}`).join(' '), '|', pfdNotes(n, u.node, x.r.actions, true).join(' ')); }
  }
  console.log(acts, jam);
}
