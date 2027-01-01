// The hands of the tournament run that are played with small raises (R-3): when a table has them, and what a finished hand leaves in the
// run's records and log (tourneyRun.ts finishHand).
import { HAND_CLASSES } from '../hands';
import { FinishExtra, FreeDecision, HandPlan, HandResult, RunDecision, RunState, showdownText } from '../tourneyRun';
import type { TableAct, TableDecision, TableView } from './tableHand';

const STREETS_TEXT = { preflop: '', flop: 'Flop: ', turn: 'Turn: ', river: 'River: ' };
/** The option as the records name it: small letters, without the bb a call or an all-in says anyway. */
const short = (label: string) => label.charAt(0).toLowerCase() + label.slice(1);

/** The hand in one line: folds before anybody is in are left out. */
export function tableText(plan: HandPlan, acts: readonly TableAct[], res: HandResult): string {
  const who = (p: number) => (p === plan.heroPos ? `Bạn (${plan.labels[p]})` : plan.labels[p]);
  const first = acts.findIndex((a) => a.text !== 'Fold'), told = acts.filter((a, i) => a.text !== 'Fold' || a.street !== 'preflop' || a.seat === plan.heroPos || (first >= 0 && i > first && acts.slice(0, i).some((b) => b.seat === a.seat && b.text !== 'Fold')));
  const parts = (['preflop', 'flop', 'turn', 'river'] as const).flatMap((s) => {
    const xs = told.filter((a) => a.street === s);
    if (!xs.length) return [];
    // checks all round say one thing
    return [STREETS_TEXT[s] + (s !== 'preflop' && xs.every((a) => a.text === 'Check') ? 'check hết' : xs.map((a) => `${who(a.seat)} ${short(a.text)}`).join(', '))];
  });
  if (res.inHand.length === 1) parts.push(`${who(res.inHand[0])} ăn pot`);
  return [...parts, ...showdownText(plan, res)].join(' → ');
}

/** The price of a call on chips alone (0..1), null when there was nothing to call. */
const priceOf = (d: TableDecision): number | null => { const x = d.options.find((o) => o.kind === 'call'); return x ? x.adds / (d.pot + x.adds) : null; };

/** What the finished hand leaves in the run. */
export function tableRecord(st: RunState, plan: HandPlan, v: TableView): FinishExtra {
  const decisions: RunDecision[] = [], frees: FreeDecision[] = [], hero = plan.heroPos;
  const base = { no: plan.no, pos: plan.labels[hero], stackBb: plan.stacks[hero], hand: HAND_CLASSES[plan.cls[hero]].label };
  for (const d of v.decisions) {
    const action = short(d.options[d.chosen].label);
    if (!d.grade || d.lost === undefined) { if (d.options.length > 1) frees.push({ ...base, title: d.title, action, need: priceOf(d) }); continue; }
    const at = d.best ?? d.loss!.reduce((b, x, i) => (x < d.loss![b] || !Number.isFinite(d.loss![b]) ? i : b), 0);
    decisions.push({
      ...base, level: st.level, title: d.title, action, best: d.lost < 0.005 ? action : short(d.options[at].label), grade: d.grade, ev_loss_bb: d.lost, stake_bb: d.stake!,
      ev_loss_icm: d.share ?? null, lossBuyIns: d.share === undefined ? null : d.share * st.pool, mode: plan.game.mode,
    });
  }
  const asked = v.decisions.length > 0;
  return { ...(asked ? {} : { auto: true }), table: { decisions, frees, text: `${v.autoFolded ? `Tự fold ${base.hand} cho bạn: ` : ''}${tableText(plan, v.acts, v.result!)}`, involved: v.acts.some((a) => a.seat === hero && a.text !== 'Fold') } };
}

/** The strongest reason to show the hand although he had no choice in it: he was in it, or it ended his tournament. */
export const tableShown = (plan: HandPlan, v: TableView): boolean => v.decisions.length > 0 || v.result!.inHand.length > 1 && v.result!.inHand.includes(plan.heroPos);
