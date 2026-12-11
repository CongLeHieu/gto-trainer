// FIX-3 reviewer probe: situationText of a call record whose spot fails validation (legacy / corrupt row).
import { situationText, positionOf, betterAction } from '../../src/lib/drillReport';
const base = { node: 'call', action: 'fold', hand: 'AKo' } as any;
const ok = { ...base, spot: { n: 8, hero: 7, opener: 5, stacks: [10, 10, 10, 10, 10, 10, 10, 10] } };
const legacy = { ...base, spot: { n: 8, hero: 7, opener: 5 } }; // no stacks
console.log(JSON.stringify({ ok: [positionOf(ok), situationText(ok), `${ok.action} → ${betterAction(ok)}`], legacy: [positionOf(legacy), situationText(legacy)] }));
