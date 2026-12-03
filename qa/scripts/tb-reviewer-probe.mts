// T-B reviewer probe: (1) the decision clock keeps the FIRST onTimeout / live closures of a hand across a remount
// (stale closure, R-1); (2) a pre-T-B build (rollback) resets a stored Cấp 3/4 state to the default (R-?).
import { clockShow, clockPause } from '../../src/components/DrillModes';
import { parseLevelState } from '../../src/lib/drillLevel';
import { parseLevelState as oldParse } from './tb-reviewer-oldlevel.tmp';

const key = {};
const fired: string[] = [];
// First SpotView instance (uid A), then it unmounts (tab switch) and a new instance shows the same hand (uid B).
clockShow(key, 1, () => true, () => fired.push('instance-1 (uid A)'));
clockPause('view', true);
clockShow(key, 1, () => true, () => fired.push('instance-2 (uid B)'));
await new Promise((r) => setTimeout(r, 1300));
console.log('timeout fired by:', fired);
clockPause('view', true);

const stored = JSON.stringify({ v: 1, level: 4, auto: false, window: [{ g: 'best', l: 0, s: 1, h: true, t: true }] });
console.log('new parse:', JSON.stringify(parseLevelState(stored)));
console.log('old (origin/main) parse:', JSON.stringify(oldParse(stored)));
process.exit(0);
