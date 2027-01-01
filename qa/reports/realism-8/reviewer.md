# Reviewer, realism-8 (HEAD d631c38)

Scope: the last commit for correctness, the whole branch diff (`src`, `tests`, `scripts`) for simplification and security. The full test suite was not run. No critical finding and nothing exploitable.

## R-1 (major, CONFIRMED) A bolder answer is capped at Inaccuracy whatever it costs
- Where: `src/lib/unevenStacks.ts:148` (`bolder` in `softBounty`).
- What: `clearFold` is false whenever the best action is not a fold, and no loss limit applies. So every all-in where the solution raises or calls is capped at 0.29bb. The on-screen note promises this only for close hands ("tay sát nút").
- Repro: gg PKO, 1000 entries, mid, chipEV, stacks (action order) 30/26/40/22/40/35/12/30, seat 4 (40bb) opens first in. Shoving AA instead of raising loses 1.91bb: Blunder becomes Inaccuracy. KK 1.32bb and QQ 1.02bb do the same. 24 of 114 dealt hands are softened. Seat 5 (35bb) facing that open: shoving AA loses 1.48bb, 54s 1.03bb, both Blunder to Inaccuracy.
- By the same code, a hand that folds by 0.1bb against a raise but loses several bb as a shove is capped too.
- Fix: limit it by the loss of the chosen action, as `thin` does: `d.open && RANK[chosen] > RANK[best] && score.lossBb < limit`, with `limit` = the clear-fold threshold of the node (ICM / rfi / other). This also covers a clear fold. Add AA all-in over a raise as a regression test.

## R-2 (minor, CONFIRMED by reading) The "thin all-in" relief can never apply in ICM, but the screen promises it
- Where: `src/lib/unevenStacks.ts:149`; note at `src/components/preflopDrillRun.ts:296`.
- What: in ICM `thin` needs `lossBb < 0.1`, and the next line returns unchanged at `lossBb <= 0.29` (`CALL_LOW_CAP_BB`). Passing on an all-in worth 0.35bb in ICM is a Mistake, next to a note saying Inaccuracy at most.
- Fix: use a threshold above 0.29bb in ICM, or drop the ICM branch and show the grading half of the note only in chipEV.

## R-3 (minor, CONFIRMED by reading) A stored bounty of 0 shows "bounty NaNbb" on replay
- Where: `src/components/preflopDrillRun.ts:305` (`paid[0] / units![0]`); `src/lib/drillPreflopHistory.ts:159` accepts bounties from 0.
- What: a saved decision with `bounties[0] = 0` passes validation, then 0/0 reaches every seat label. Only malformed data in the player's own rows or localStorage can do it; the app draws at least 1.
- Fix: compute the unit directly, `bountyPayoff(ig.game, 1) / (res.icm?.chipValue ?? 1)`, next to `paid`.

## R-4 (minor, CONFIRMED) New grading rules without a regression test
- `src/lib/drillPreflop.ts:363-367` (short SB fold / short BB call count as fine; this also changes the even-stack drills), and in `unevenStacks.ts` the `crowded` rule, `thin` when it does soften, and `oneAnswer`. No test names them. CLAUDE.md asks for one per fix in `src/lib`.
- Fix: one case on each side of the 0.25bb, 0.5bb and 0.6bb limits, one SB/BTN fold of a bounty-only call, one node above 97 %.

## Simplification
- S-1 `src/lib/unevenStacks.ts:118-123`: `bountyOpen` and `heroHunted` repeat the same long seat predicate. Extract `const someoneIn = (r, test) => !isCallVsJam(r.node.kind) && r.labels.some(...)`; `heroHunted` is then `r.actions.includes('allin') && someoneIn(r, covered)`.
- S-2 `src/lib/pushfoldMulti.ts:850-869`: `poolLeft`, `bbPerBuyIn` and `poolPerBuyIn` take `b`, which is always `s.bounty`, and the last two repeat the `1 - 2 / playersLeft` factor. Return that factor from `poolLeft` once, so the chipEV and ICM prices cannot drift apart.
- S-3 `src/components/preflopDrillRun.ts:372`: field `t` of `table` is written (`t: own`) and never read. Remove it.

## Security
Checked: saved decisions read back (seat arrays are length- and range-checked, text is capped), settings passed to running drills, rendering of the new fields. All text goes through React; the diff has no raw HTML, new query or schema change. Nothing exploitable found.

## Checked and fine
The new bounty price (20bb early, 5.8bb mid, 1.5bb bubble for a 1x bounty on the gg preset), the price line with the bounty, termination of the table search, and the early-PKO note, still true with the new price.
