# RD-3 realism check: start page of a new visitor

Played at http://localhost:4180, fresh contexts, 390x844, all five hands with both answers (`qa/scripts/rd3-realism.cjs`). Numbers solved again in ICM and chipEV (`qa/scripts/rd3-realism.mts`); `tests/rd3-welcome.test.ts` passes.

| Decision | Real table | App | Verdict |
|---|---|---|---|
| 1 KJo BTN 9.5bb, folded to hero | fold, limp, raise, all-in | fold, all-in; note beside the buttons | OK |
| 2 K7o BB 24bb vs SB all-in 9bb | fold, call 8bb | same | OK |
| 3 KQo CO 9.5bb vs UTG all-in 11bb | fold, call all-in; BTN, SB, BB still to act | same options | Options OK, prompt wrong (R-1) |
| 4 Q4o SB 7bb, folded to hero | fold, limp, raise, all-in | fold, all-in; note | OK |
| 5 A8o UTG 11bb | fold, limp, raise, all-in | fold, all-in; note | OK |

Seats, button, blinds, 1bb ante, pots (2.5 / 11 / 13.5bb) and call prices (8 / 9.5bb) are right. Nothing is played for the user.

| Hand | ICM diff (shown) | chipEV diff | Need, ICM / chips |
|---|---|---|---|
| KJo | +1.06 | +1.43 | - |
| K7o | +1.58 | +1.79 | 43.2% / 42.1% |
| KQo | -0.71 | -0.26 | 46.6% / 44.2% |
| Q4o | +0.61 | +0.71 | - |
| A8o | -0.30 | -0.28 | - |

The best action is the same in both models for all five.

## Findings
- **R-1 major, misleading.** Hand 3 says "UTG all-in 11bb, những người khác đã fold", but BTN, SB and BB still hold cards and act after the hero. The oval and the note below contradict it. `Welcome.tsx`, `wl-prompt`. Fix: when seats remain behind, say "những người ở giữa đã fold, sau bạn còn BTN, SB, BB".
- **R-2 major, misleading.** The grades use ICM (top15 preset, 150 places paid), but the page never says ICM, how many are paid, or that losses are ICM-adjusted. In hand 3 a player who works from the screen gets 9.5 / (13.5 + 9.5) = 41.3%, and KQo's 43% looks like a call. The true chip price is 44.2% (1.5bb of the shove is uncalled) and ICM makes it 46.6%. Of the 0.71bb loss, about 0.45bb is ICM. Fix: add "150 người có thưởng" to the header, and in hand 3 say that UTG gets 1.5bb back and that the need includes prize pressure (ICM).
- **R-3 minor.** Hand 2's 51% holds only against the solver's wide SB range, and the text does not say so. Against a 35% shoving range K7o has 39.8%, against 22% it has 34.3%; both are under the 43% needed. Fix: add "SB ở đây shove rất rộng; gặp người shove chặt thì fold".
- **R-4 minor.** "chấm ngay theo lời giải GTO" has no qualifier; the model is push/fold with at most one caller. Fix: "theo lời giải GTO all-in hoặc fold".

## Not checked
Desktop layout, reload in the middle of a hand, signed-in users, and the drill after the `Verdict` move (`DrillVerdict.tsx` was read only). The two SB ranges in R-3 are my own examples, not measured player data.
