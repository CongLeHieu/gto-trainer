// QA B-5 simplify: Study report + Push/Fold solver snapshot (run before/after a refactor and diff):
// npx vite-node qa/scripts/b5-simplify-snapshot.mts > out.json
// Covers HU open, 9-max ICM bubble call node (single and chipEV ↔ ICM), PKO with ↔ without bounty (call + open node).
import { createHash } from 'node:crypto';
import * as study from '../../src/lib/study';
import { gameFromSettings, gameKey, solveMultiPushFold, withTies } from '../../src/lib/pushfoldMulti';
import { loadEquityMatrix } from '../../src/lib/pushfold';
import { sitePreset, withFieldSize, withStage, withTableSize } from '../../src/lib/tournament';
import matrixData from '../../src/lib/equity-matrix.json';
import tieData from '../../src/lib/equity-ties.json';

const m = withTies(loadEquityMatrix(matrixData), tieData);
const lib = study as Record<string, any>;
// The display rule (before B-5 simplify it lived in StudyTab.tsx): mix inside the EV-tie band, else the pure action.
const shownLocal = (freq: number, diffBb: number) => {
  const b = study.evBand(freq, diffBb);
  return b === 'tie' ? freq : b === 'play' ? 1 : 0;
};
const base = { mode: 'chipEV' as const, stackSource: 'uniform' as const, uniformBb: 10, pko: false, heroFromBb: null, openerFromBb: 2 };
const gg9 = withTableSize(withStage(withFieldSize(sitePreset('gg'), 1000), 'bubble'), 9);
const pkoSeats = { ...withStage(sitePreset('gg'), 'mid'), stacks: [12, 30, 8, 15, 20, 10, 25, 18], bounties: [1, 2, 1, 1.5, 1, 1, 3, 1], heroSeat: 3, buttonSeat: 1 };
const spots: [string, any, any, study.StudyCompare][] = [
  ['huOpen', withTableSize(sitePreset('stars'), 2), { ...base, action: 'open' }, 'none'],
  ['huCall', withTableSize(sitePreset('stars'), 2), { ...base, action: 'call', heroFromBb: 0, openerFromBb: 1 }, 'none'],
  ['icmBubbleCall', gg9, { ...base, mode: 'icm', pko: true, action: 'call', heroFromBb: 0, openerFromBb: 2 }, 'none'],
  ['icmBubbleCallCmp', gg9, { ...base, mode: 'icm', pko: true, action: 'call', heroFromBb: 0, openerFromBb: 2 }, 'icm'],
  ['icmBubbleUtgOpen', gg9, { ...base, mode: 'icm', action: 'open', heroFromBb: 8 }, 'none'],
  ['pkoCmpCall', pkoSeats, { ...base, stackSource: 'settings', pko: true, action: 'call', heroFromBb: 1, openerFromBb: 2 }, 'bounty'],
  ['pkoCmpOpen', pkoSeats, { ...base, stackSource: 'settings', pko: true, action: 'open', heroFromBb: 2 }, 'bounty'],
  ['pkoUniformBountyFallsBack', gg9, { ...base, pko: true, action: 'open' }, 'bounty'],
];
const clean = (x: unknown) => JSON.parse(JSON.stringify(x, (_, v) => (typeof v === 'number' && !Number.isFinite(v) ? String(v) : v)));
const out: Record<string, unknown> = {};
for (const [name, s, choice, compare] of spots) {
  // Before: the UI gated the bounty comparison; after: studyGames does.
  const cmp = compare === 'bounty' && !study.bountyCompareAvailable(s, choice) ? 'none' : compare;
  const sp = study.studyGames(s, choice, cmp);
  const reports = sp.games.map((g) => {
    const r = study.studyReport(m, g.game, solveMultiPushFold(m, g.game, study.STUDY_SOLVE), sp.node) as any;
    const shown = r.shown ?? Array.from(r.freq, (f: number, h: number) => (lib.shownFreq ? lib.shownFreq(r, h) : shownLocal(f, r.diffBb[h])));
    const band = r.band ?? Array.from(r.freq, (f: number, h: number) => study.evBand(f, r.diffBb[h]));
    const { villain, villainRange, ...rest } = r;
    const core = r.node.action === 'open' ? rest : { ...rest, villain, villainRange };
    delete core.shown; delete core.band;
    return {
      core, shown, band, summary: study.rangeSummary(r), counts: study.evBandCounts(r), borderline: study.borderline(r, 12, 'all', study.BORDERLINE_BB),
      text: [0, 50, 100, 168].map((h) => [study.formatEv(r, r.evAction[h], study.poolInBuyIns(s)), study.formatDiff(r, r.diffBb[h], study.poolInBuyIns(s))]),
    };
  });
  const diff = reports.length === 2 ? study.strategyDiff(reports[0].shown, reports[1].shown) : null;
  out[name] = clean({ keys: sp.games.map((g) => gameKey(g.game)), labels: sp.labels, node: sp.node, errors: sp.errors, bountyEvent: sp.bountyEvent, reports, diff });
}
// Push/Fold tab: default solves (published strategies, reach) must stay identical.
for (const [name, s, c] of [['pf9', gg9, { mode: 'icm', stackSource: 'uniform', uniformBb: 10, pko: true }], ['pfPko', pkoSeats, { mode: 'chipEV', stackSource: 'settings', uniformBb: 10, pko: true }]] as const) {
  const r = solveMultiPushFold(m, gameFromSettings(s, c as any).game);
  out[name] = createHash('sha256').update(JSON.stringify(clean(r))).digest('hex');
}
console.log(JSON.stringify(out));
