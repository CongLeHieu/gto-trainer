// Realism 13, blocker: the solver has no push row for the BB, realStrategy adds an undefined one and the push/fold table reads it. npx vite-node
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { realStrategy } from '../../src/lib/shortRanges';
import { shippedTieMatrix } from '../../tests/helpers';
for (const n of [3, 8]) { const g = { stacks: Array(n).fill(10), ante: { type: 'bb', amount: 1 }, mode: 'chipEV' } as never, r = solveMultiPushFold(shippedTieMatrix(), g, {}), x = realStrategy(g, r); console.log(n, 'solver push rows', r.push.length, 'call rows', r.call.length, '| realStrategy push rows', x.push.length, 'last', x.push[n - 1], 'call rows', x.call.length, 'last', x.call[n - 1]); }
