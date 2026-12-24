// QA T-7 tester: stored run states for browser checks (near win, corrupt). Usage: npx vite-node qa/scripts/t7-tester-states.mts > /tmp/t7-states.json
import { startRun, defaultRunConfig } from '../../src/lib/tourneyRun';
import { sitePreset, withEventType } from '../../src/lib/tournament';
const s = withEventType(sitePreset('gg'), 'freezeout');
const st = startRun(s, { ...defaultRunConfig(s), start: 'finalTable', model: 'chipEV', speed: 'hyper' }, 42);
const hero = st.seats.findIndex((x) => x?.id === 0);
const vil = st.seats.findIndex((x, i) => x && i !== hero);
const near = structuredClone(st);
near.seats = near.seats.map((x, i) => (i === hero ? { id: 0, chips: st.total - 1.5 } : i === vil ? { id: x!.id, chips: 1.5 } : null));
near.button = hero;
const noTrail = structuredClone(st) as Partial<typeof st>; delete noTrail.trail;
const badFinish = { ...structuredClone(st), finish: { place: 'x' } };
console.log(JSON.stringify({ near, noTrail, badFinish }));
