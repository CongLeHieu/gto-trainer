// QA B-5 reviewer: a call node behind a forced (all-in) caller is unreachable; what does the report show?
import { it } from 'vitest';
import { solveMultiPushFold, MultiGame } from '../../src/lib/pushfoldMulti';
import { studyReport, rangeSummary } from '../../src/lib/study';
import { shippedTieMatrix } from '../../tests/helpers';

it('unreachable call node', () => {
  const m = shippedTieMatrix();
  // 4 players: CO? labels UTG? n=4 -> ['CO','BTN','SB','BB']; SB has 0.5bb (all-in on its blind).
  const g: MultiGame = { stacks: [10, 10, 0.5, 10], ante: { type: 'none', amount: 0 }, mode: 'chipEV' };
  const res = solveMultiPushFold(m, g, { evs: true });
  console.log('forced', JSON.stringify(res.forced));
  const r = studyReport(m, g, res, { action: 'call', hero: 3, opener: 1 });
  const s = rangeSummary(r);
  console.log('reach', r.reach, 'forced', r.forced, 'pct', s.pct.toFixed(1), 'mixed', s.mixed, 'freq72o', r.freq[0], 'eq', r.equity[0], 'diff', r.diffBb.slice(0, 3));
});
