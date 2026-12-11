// poker-critic B-58: "Bàn của tôi" on the U-1 table, all 8 button rotations. Plan (nodes / skipped), then a solve per
// rotation and a report per planned node: play %, AA freq, degenerate, premium-dealing node, rare / forced, reach.
// Also the AC-4 6-max deep-BTN fixture solved (is a 45bb BTN shove at 12bb effective a sane push/fold spot?).
import { shippedMatrix } from '../../tests/helpers';
import { sitePreset, withStage, TournamentSettings, defaultBountyUnits } from '../../src/lib/tournament';
import { defaultDrillConfig, scoreDecision, heroDiffBb, ownAvg, heroUnit } from '../../src/lib/drill';
import { tablePlan } from '../../src/lib/drillTable';
import { generateTableSpot } from '../../src/lib/drillTableSpot';
import { solveMultiPushFold, positionLabels, MultiGame } from '../../src/lib/pushfoldMulti';
import { studyReport, STUDY_SOLVE, isDegenerate, pickDrillNodes } from '../../src/lib/study';
import { premiumNode } from '../../src/lib/drillPremium';
import { rangeWeight } from '../../src/lib/hands';
const playShare = (r: { freq: ArrayLike<number> }) => rangeWeight(r.freq); // inlined in drillPremium (B-58 simplify)
import { HAND_CLASSES } from '../../src/lib/hands';
const m = shippedMatrix();
const AA = HAND_CLASSES.findIndex((h) => h.label === 'AA');
const u1: TournamentSettings = {
  ...withStage(sitePreset('gg'), 'finalTable'), stacks: [45, 12, 28, 8, 60, 19, 33, 15], bounties: [3, 1, 2, 1, 5, 1.5, 2, 1], heroSeat: 4, buttonSeat: 2,
};
const variant = process.argv[2] ?? 'u1';
const S: TournamentSettings = variant === 'nob' ? { ...u1, bounties: undefined } : variant === 'mid' ? { ...withStage(sitePreset('gg'), 'mid'), stacks: u1.stacks, heroSeat: 4, buttonSeat: 2 } : u1;
const cfg = { ...defaultDrillConfig(S), rotate: true };
console.log('variant', variant, 'source', cfg.source, 'pko', cfg.pko, 'model', cfg.model, 'stage', S.stage, 'left', S.playersLeft, 'defaultUnits', defaultBountyUnits(S));
const n = S.stacks!.length;
const L = positionLabels(n);
const cache = new Map<string, ReturnType<typeof solveMultiPushFold>>();
for (let t = 0; t < n; t++) {
  const p = tablePlan(S, cfg, t);
  const g = p.game!;
  const hero = p.hero;
  console.log(`\n== turn ${t}: button s${p.settings.buttonSeat} hero=${L[hero]} (s${S.heroSeat} ${g.stacks[hero]}bb) stacks=${g.stacks.join(',')} mode=${g.mode} units=${g.bounty?.units.join(',') ?? '-'} payouts=${g.payouts?.length}`);
  console.log('  nodes:', p.nodes.map((x) => x.action === 'open' ? `open ${L[x.hero]}` : `call vs ${L[x.opener]}(${g.stacks[x.opener]})`).join('; ') || '-', '| skipped:', p.skipped.map((x) => `s${x.seat}/${L[x.pos]} ${x.stack} ${x.reason}`).join(', '), '| errors:', p.errors.join(' / '));
  if (!p.nodes.length) continue;
  const key = g.stacks.join(',');
  const t0 = Date.now();
  const res = solveMultiPushFold(m, g, STUDY_SOLVE);
  for (const node of p.nodes) {
    const r = studyReport(m, g, res, node);
    const ex = { ...r } as any;
    let worst = 0, worstH = -1;
    for (let h = 0; h < 169; h++) { const sc = scoreDecision(ex, h, r.evAction[h] >= r.evFold[h] ? 'fold' : 'play'); if (sc.lossBb > worst) { worst = sc.lossBb; worstH = h; } }
    const ua = ownAvg(ex, AA);
    console.log(`  ${node.action === 'open' ? 'open' : 'call vs ' + L[node.opener]}: play ${(100 * playShare(r)).toFixed(1)}% AA=${r.freq[AA].toFixed(2)} degen=${isDegenerate(r)} prem=${premiumNode(r)} rare=${r.rare} forced=${r.forced} reach=${(r as any).nodeReach?.toFixed?.(3) ?? '?'} heroChip/table=${(r.heroChipValue! / r.chipValue).toFixed(3)} ownAvgApplies=${ua !== null} worstLoss=${worst.toFixed(2)}bb(${worstH >= 0 ? HAND_CLASSES[worstH].label : '-'}) kept=${pickDrillNodes([node], () => r, 1, true).length === 1}`);
  }
  console.log(`  solve ${Date.now() - t0}ms`);
}
// AC-4 deep BTN: 6-max 45bb BTN vs 12 / 8 blinds, FT-ish ICM and chipEV
for (const mode of ['chipEV', 'icm'] as const) {
  const g: MultiGame = { stacks: [15, 30, 20, 45, 12, 8], ante: { type: 'bb', amount: 1 }, mode, ...(mode === 'icm' ? { payouts: [0.4, 0.25, 0.15, 0.1, 0.06, 0.04] } : {}) } as MultiGame;
  const res = solveMultiPushFold(m, g, STUDY_SOLVE);
  const r = studyReport(m, g, res, { action: 'open', hero: 3, opener: 3 });
  const sb = studyReport(m, g, res, { action: 'call', hero: 4, opener: 3 });
  const bb = studyReport(m, g, res, { action: 'call', hero: 5, opener: 3 });
  console.log(`deep BTN 45 vs 12/8 ${mode}: BTN shove ${(100 * playShare(r)).toFixed(1)}% reach=${(r as any).nodeReach?.toFixed?.(3)} SB call ${(100 * playShare(sb)).toFixed(1)}% BB call ${(100 * playShare(bb)).toFixed(1)}% degen=${isDegenerate(r)}`);
}
