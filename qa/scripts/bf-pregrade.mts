import { readFileSync } from 'node:fs';
import { withTies } from '../../src/lib/chips'; import em from '../../src/lib/equity-matrix.json'; import tm from '../../src/lib/equity-ties.json';
import { loadEquityMatrix } from '../../src/lib/pushfold'; import { preflopService } from '../../src/lib/preflopService'; import { PREFLOP_GRID_ID } from '../../src/lib/preflopGridId';
import { PLAY_SPOTS, playGame } from '../../src/lib/play/spots'; import { preflopReport } from '../../src/lib/preflopStudy'; import { scorePreflop, pfLosses } from '../../src/lib/drillPreflop'; import { HAND_CLASSES } from '../../src/lib/hands';
const m = withTies(loadEquityMatrix(em as any), tm as any);
const svc = preflopService({ m, fetchFile: async (n: string) => JSON.parse(readFileSync(`public/preflop/${PREFLOP_GRID_ID}/${n}.json`, 'utf8')) } as any);
const S = '99 88 77 66 55 44 33 22 AQs AJs ATs A9s A5s A4s A2s KQs KJs KTs QJs JTs T9s 98s 87s 76s 65s AJo ATo A9o A5o A2o KQo KJo'.split(' ');
for (const s of PLAY_SPOTS) { const r: any = await svc.get(playGame(s) as any, s.opener); const R: any = preflopReport(r, { kind: 'vsRaise', hero: 8, opener: s.opener } as any); const i = R.actions.indexOf('call'); let miss = 0, all = 0; const out: string[] = [];
  for (const l of S) { const h = HAND_CLASSES.findIndex((x: any) => x.label === l), n = HAND_CLASSES[h].combos.length, q = scorePreflop(R, h, i); all += n; const off = R.freq[i][h] < .02; if (off) miss += n; out.push(`${l} ${q.grade}${off ? '(no flop grade)' : ''} -${pfLosses(R, h).loss[i].toFixed(2)}, best ${R.actions[q.best]}`); }
  console.log(`\n${s.id} BB call: not in flop range ${miss}/${all} combos\n` + out.join(' | ')); }
