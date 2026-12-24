// "Bàn của tôi" (B-58): DrillTab's summary and table errors, and the plan the preview panel shows, from one cached
// turn-0 plan. Pure module; only the lazy DrillTable panel imports it (DrillTab gets planInfo from that chunk), so it is
// not in the drillTable.ts chunk the DrillRun engine loads.
import { NO_NODE, PlanConfig, tablePko, tablePlan, TablePlan } from './drillTable';
import { positionLabels } from './pushfoldMulti';
import { STAGE_LABELS, TournamentSettings } from './tournament';

/**
 * Turn-0 plans by settings object (immutable) and the config fields a plan reads: DrillTab's summary and the panel share
 * one computation, and a draft change elsewhere (hard share, modes) reuses it.
 */
const plans = new WeakMap<TournamentSettings, Map<string, TablePlan>>();
export function planOf(s: TournamentSettings, c: PlanConfig): TablePlan {
  const key = `${c.model}|${c.pko}|${c.nodes.join()}|${c.rotate}|${c.villain ?? ''}`;
  let byCfg = plans.get(s);
  if (!byCfg) plans.set(s, byCfg = new Map());
  let p = byCfg.get(key);
  if (!p) byCfg.set(key, p = tablePlan(s, c));
  return p;
}

/**
 * DrillTab's summary text ("Bàn của tôi · … · k tình huống") and the plan errors (they disable the start button). With
 * rotation, the current button having no node is not an error while another turn has one (QA B-58 R-2: the run starts
 * at the first turn with a node, nextTableSpot).
 */
export function planInfo(s: TournamentSettings, c: PlanConfig): { summary: string; errors: string[] } {
  const p = planOf(s, c);
  if (!p.game) return { summary: 'Bàn của tôi', errors: p.errors };
  const n = p.seats.length;
  const count = c.rotate ? p.rotation : p.nodes.length;
  const where = c.rotate ? `bạn ghế ${s.heroSeat} · xoay button` : `bạn ghế ${s.heroSeat} (${p.hero >= 0 ? positionLabels(n)[p.hero] : '?'})`;
  const model = p.game.mode === 'icm' ? 'ICM' : 'chipEV';
  const summary = `Bàn của tôi · ${STAGE_LABELS[s.stage]} · ${n} người · ${where} · ${model}${tablePko(c, s) ? ', PKO' : ''} · ${count} tình huống`;
  const errors = c.rotate && count > 0 ? p.errors.filter((e) => e !== NO_NODE) : p.errors;
  return { summary, errors };
}
