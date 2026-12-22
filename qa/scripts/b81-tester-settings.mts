// B-81 tester: settings envelopes (localStorage 'gto.tournamentSettings:anon') for the browser exploration
// (qa/scripts/b81-tester-explore.cjs), with the defaults importDefaults() expects for each. Usage: npx tsx qa/scripts/b81-tester-settings.mts > out.json
import { defaultSettings, serializeSettings, withEventType, withStage, withTableSize, TournamentSettings, TableSize } from '../../src/lib/tournament';
import { settingsHeroPosition } from '../../src/lib/preflopStudy';
import { importDefaults, heroStackBb } from '../../src/lib/rangeImport';
import { positionLabels } from '../../src/lib/chips';

/** heroSeat giving position `pos` (0 = UTG .. n-1 = BB) with the button at seat 1. */
function seatFor(s: TournamentSettings, pos: number): TournamentSettings {
  for (let seat = 1; seat <= s.tableSize; seat++) {
    const t = { ...s, heroSeat: seat, buttonSeat: 1 };
    if (settingsHeroPosition(t, s.tableSize) === pos) return t;
  }
  throw new Error('no seat for ' + pos);
}
const base = (n: TableSize) => withEventType(withTableSize(defaultSettings(), n), 'freezeout');
const sc: Record<string, TournamentSettings> = {
  default: defaultSettings(),
  bbHero9: seatFor(withStage(base(9), 'mid'), 8),
  utg9early80: seatFor({ ...withStage(base(9), 'early'), avgStackBb: 80 }, 0),
  max6_25: seatFor({ ...withStage(base(6), 'mid'), avgStackBb: 25 }, 3),
  hu: seatFor({ ...withStage(base(2), 'mid'), avgStackBb: 18 }, 0),
  huBB: seatFor({ ...withStage(base(2), 'mid'), avgStackBb: 30 }, 1),
  pkoBubble: seatFor({ ...withStage(withEventType(withTableSize(defaultSettings(), 8), 'pko'), 'bubble') }, 5),
  stacks12: seatFor({ ...withStage(base(9), 'mid'), stacks: [12, 30, 30, 30, 30, 30, 30, 30, 30] }, 0),
  short9: seatFor({ ...withStage(base(9), 'mid'), avgStackBb: 9 }, 4),
  ante15: seatFor({ ...withStage(base(9), 'mid'), ante: { type: 'bb', amount: 1.5 }, avgStackBb: 12 }, 4),
  open23: seatFor({ ...withStage(base(8), 'mid'), open: { ...defaultSettings().open, openBb: 2.3 } }, 5),
  sbHero6: seatFor({ ...withStage(base(6), 'mid'), avgStackBb: 15 }, 4),
};
const out: Record<string, unknown> = {};
for (const [k, s] of Object.entries(sc)) {
  const fixed = { ...s, heroSeat: s.stacks ? s.heroSeat : s.heroSeat };
  if (s.stacks) { // hero must sit on stacks[heroSeat-1] = 12
    const st = [...s.stacks]; st[s.heroSeat - 1] = 12; st[0] = s.heroSeat === 1 ? 12 : 30; fixed.stacks = st;
  }
  const d = importDefaults(fixed);
  out[k] = { env: JSON.stringify(serializeSettings(fixed)), n: fixed.tableSize, labels: positionLabels(fixed.tableSize), hero: settingsHeroPosition(fixed, fixed.tableSize), stack: heroStackBb(fixed), defaults: d };
}
console.log(JSON.stringify(out, null, 1));
