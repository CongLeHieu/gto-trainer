// QA B-66a reviewer repro: an onReady callback that throws poisons lazyClient.get() for good.
// Run: node --experimental-strip-types qa/scripts/b66a-lazyclient-waiter-throw.mts
import { lazyClient } from '../../src/lib/lazyClient.ts';
let loads = 0;
const c = lazyClient(async () => { loads++; return 'client'; });
c.onReady(() => { throw new Error('listener threw'); });
for (let i = 0; i < 3; i++) await c.get().then((v) => console.log('get ->', v), (e) => console.log('get rejected:', e.message));
console.log('current():', c.current(), '| loads:', loads);
