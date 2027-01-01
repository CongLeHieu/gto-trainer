// Reviewer R10: postflopLookupRun when the model select is changed while a flop is loading.
import { expect, it, vi } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
let go: () => void = () => {};
vi.mock('../../src/components/flopFiles', () => ({ loadFlop: (n: string) => new Promise((ok) => { go = () => ok(JSON.parse(readFileSync(`public/flops/8c697b02a7d7a20b/${n}.json`, 'utf8'))); }), dropFlops() {} }));
import { lookup, openFlop } from '../../src/components/postflopLookupRun';
it('label follows the select, not the solution', async () => {
  openFlop(0, {} as never);
  lookup.set({ model: 'bubble' }); // what the <select> does; it is not disabled while busy
  go();
  await vi.waitFor(() => expect(lookup.get().streets.length).toBe(1));
  const s = lookup.get();
  console.log({ header: s.model, worth: s.streets[0].worth, live: s.streets[0].live });
  expect(s.model === 'chips').toBe(!s.streets[0].worth);
});
