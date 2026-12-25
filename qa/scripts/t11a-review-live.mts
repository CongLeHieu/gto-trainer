// QA T-11a reviewer checks: precision of live solves cut by time (slow device), and grades of hands outside the solver range.
import { playHand, PlayView } from '../../src/lib/play/playHand';
import { PLAY_SPOTS } from '../../src/lib/play/spots';
import { runSolve } from '../../src/lib/postflop/postflop';
import { SOLVE_LIMITS } from '../../src/lib/postflop/spot';
import { newEngine, nodeDeps } from '../../tests/playHelpers';
const calm = (v: PlayView) => Math.max(0, v.ask!.options.findIndex((o) => o.kind === 'call' || o.kind === 'check'));
const cap = Number(process.argv[2]);
let off = 0, offGraded = 0, hands = 0;
for (let seed = 1; seed <= 14 && hands < 8; seed++) {
  const d = nodeDeps(calm); const lines: string[] = [];
  d.solve = async (config, limits) => {
    const s = newEngine().create(config), t0 = Date.now();
    runSolve(s, { ...limits, maxMs: limits.maxMs / cap, step: SOLVE_LIMITS[config.board.length === 4 ? 'turn' : 'river'].step });
    const sol = s.result(), ms = Date.now() - t0;
    const own = sol.hands.map((hs) => Math.min(...hs.map((h) => h.weight)));
    lines.push(`${config.board.length === 4 ? 'turn' : 'river'} hands ${sol.hands.map((h) => h.length)} entries ${s.entries()} it ${sol.iterations} expl ${sol.exploitability.toFixed(2)}% ${ms}ms minW ${own}`);
    return { sol, actionEv: async (n, r) => s.actionEv(n, r) };
  };
  const v = await playHand(PLAY_SPOTS[0], false, seed, d);
  if (v.board.length < 4) continue;
  hands++;
  console.log('seed', seed, lines.join(' | '));
  const h = v.log.filter((x) => x.who === 'hero' && x.street !== 'preflop' && x.options.length > 1);
  console.log('   ', h.map((x) => `${x.street} ${x.options[x.chosen].label} freq ${x.freq?.map((f) => f.toFixed(2)) ?? 'null'} grade ${x.grade} ${x.noGrade ?? ''} loss ${x.loss?.[x.chosen].toFixed(2)}`).join(' ; '));
  if (h.some((x) => x.noGrade === 'offRange')) { off++; if (h.some((x) => !x.freq && x.grade)) offGraded++; }
}
console.log({ hands, off, offGraded });
