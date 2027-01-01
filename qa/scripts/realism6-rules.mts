// Rules probes of src/lib/play/betting.ts (round realism-6): npx vite-node qa/scripts/realism6-rules.mts
import { act, legal, nextStreet, startPreflop, allInHand, Betting, Move } from '../../src/lib/play/betting';
import { lineKey } from '../../src/lib/play/tableNodes';
const go = (s: Betting, ...m: Move[]) => m.reduce((x, y) => act(x, y), s), R = (to: number): Move => ({ kind: 'raise', to }), C: Move = { kind: 'call' }, F: Move = { kind: 'fold' }, K: Move = { kind: 'check' };
const L = (t: string, s: Betting) => console.log(t, '| turn', s.turn, s.turn === null ? '' : JSON.stringify(legal(s)), 'level', s.level, 'step', s.step);
const bl = (n: number) => Array.from({ length: n }, (_, p) => (p === n - 1 ? 1 : p === n - 2 ? 0.5 : 0));
// 1 BB all-in for less than the SB, folded to SB
let b = [0, 0.5, 0.4]; L('BB all-in 0.4, BTN folds, SB', go(startPreflop([20, 20, 0.4], b), F));
b = [0, 0.5, 0.7]; L('BB all-in 0.7, BTN folds, SB', go(startPreflop([20, 20, 0.7], b), F));
// 2 two short all-ins adding up to a full raise (TDA 47): UTG opens 2.5 (step 1.5), all-in 3.5, all-in 4.4 : +1.9 >= 1.5
L('open 2.5, jam 3.5, jam 4.4, back to opener (TDA: reopened)', go(startPreflop([50, 3.5, 4.4, 50, 50], bl(5)), R(2.5), R(3.5), R(4.4), F, F));
L('open 2.5, jam 3.5, back to opener (closed)', go(startPreflop([50, 3.5, 50, 50], bl(4)), R(2.5), R(3.5), F, F));
L('open 2.5, jam 3.5, next (min raise 5)', go(startPreflop([50, 3.5, 50, 50], bl(4)), R(2.5), R(3.5)));
L('open 2.5, call, jam 3.5 (caller closed too)', go(startPreflop([50, 50, 3.5, 50], bl(4)), R(2.5), C, R(3.5), F, F));
L('limp, BB jam 1.6 short: limper', go(startPreflop([50, 50, 1.6], bl(3)), C, F, R(1.6)));
// postflop short bet
let s = nextStreet(go(startPreflop([50, 50, 1.4], bl(3)), C, C, K)); L('flop SB first', s); s = act(s, K); L('BB 0.4 behind', s); s = act(s, R(0.4)); L('BTN after 0.4 bet', s); L('SB who checked, after BTN call', act(s, C)); L('SB who checked, after BTN raise 1.4', act(s, R(1.4)));
let hu = startPreflop([20, 20], [0.5, 1]); L('HU button first', hu); hu = nextStreet(go(hu, C, K)); L('HU flop BB first', hu);
s = go(startPreflop([10, 30, 30, 30], bl(4)), R(10), C, F, C); console.log('side pot street goes on', !allInHand(s)); s = nextStreet(s); L('flop side pot, BB first', s);
console.log('limp by CO, BTN raises, BB all-in...', lineKey([{ seat: 0, kind: 'call' }], 1), lineKey([{ seat: 0, kind: 'call' }, { seat: 1, kind: 'raise' }], 0), lineKey([{ seat: 0, kind: 'call' }, { seat: 2, kind: 'call' }], 3));
// R-9 again with a caller who still has chips, so that a raise makes sense: +1.9 reopens, +1 does not
L('open 2.5, jam 3.5, jam 4.4, caller behind, opener', go(startPreflop([50, 3.5, 4.4, 50, 50], bl(5)), R(2.5), R(3.5), R(4.4), C, F));
L('open 2.5, jam 3.5, caller behind, opener', go(startPreflop([50, 3.5, 50, 50], bl(4)), R(2.5), R(3.5), C, F));
