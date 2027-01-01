# Poker critic, realism 10 (2027-01-01)

Branch `claude/project-thread-i4who4` at 6141c74 (plus the coordinator's uncommitted B-129 edit in `preflop.ts` / `preflopIcm.ts`, not audited). No full test suite, no browser check: texts were read in the source.
Scripts: `qa/scripts/r10-critic-*.mts`, `qa/scripts/flop-report-types.mts`. Flop frequencies come from the old flop set.

**Verdict:** no critical finding. ICM after the flop has the right size and, on the three flops solved, mostly the right direction. Two things should be fixed before shipping: the lookup does not say that the BB has no pairs (P-1), and the hand review leaves the later bounties out above push/fold (P-2).

## Findings

### P-1 (major) "Sau flop" teaches c-bets against a BB without pairs and does not say so
Combos in the shipped flops, after removing the near-zero hands (`r10-critic-ranges.mts`):

| Pot | BB combos | pairs | Ax suited | Ax offsuit |
|---|---|---|---|---|
| btn40 srp | 787 | 0 | 15.9 | 68.2 |
| co30 srp | 682 | 0 | 17.4 | 73.8 |
| btn20 srp | 484 | 0 | 0 | 0 |
| hu40 / hu22 / hu17 srp | 689 / 511 / 449 | 0 | 0 | 0 |

The cause is the preflop model: at 40bb against the BTN the BB shoves 22, 66 and 88 100 % of the time and raises 44 and TT (`r10-critic-vpair.mts`). GTO Wizard's 40bb BTN-BB example has the BB check-raising sets and 44 on A83.
So A-high flops at 20bb are bet 97 %, and the BB never has a set on an unpaired board.
`PlayBot.tsx` states this limit. `PostflopTab.tsx` does not: "BB còn những tay nào" shows no pairs, and a tap says "BB không có tay này ở đây".
**Fix:** one line under the spot picker when the caller's range has no pairs (derive it from the range, since utg40 does flat them), e.g. "Trong mô hình này BB không call open bằng đôi (và ở 20bb, Ax): BB không có set, nên người open bet nhiều hơn thực tế ở board có A." The real cure is the preflop model (already known).

### P-2 (major) Hand review "ICM và bounty" drops the later bounties from 13bb up; so does "Stack lệch" with ICM
`hhAnalysis.ts` `analyzeWith`: `const { bounty, ...rest } = pay.game` removes `bounty.later` with the bounty. `preflopDrillRun.ts` `subgame` solves with `preflopIcmGame(settings, stackBb, !!uneven)`, also without a bounty. The push/fold branch and Study keep it.
The same hand is therefore judged with two risk premiums: 12.6 against 8.5 points (30bb v 41bb, PKO bubble).
Measured at 18bb, BTN shoves, BB covers, before the 3.3bb bounty is added (`r10-critic-hhpko.mts`), EV of call minus fold:

| Hand | as Soi hand | with later bounties |
|---|---|---|
| KQo | -1.77 | -0.16 |
| KJs | -1.76 | 0.00 |
| A9s | -0.10 | +0.94 |

Part of the gap is the BTN's wider shove in the second solve. With about 40 % equity the bounty adds about 1.3bb: KQo stays a losing call here and becomes a winning one with the later bounties.
The ICM tab's text "Push/fold, Study và các bài luyện tính thêm phần bounty…" is untrue for "Stack lệch".
**Fix:** solve with `bounty: { ...bounty, units: all 0 }` (keeps `later`, adds no cash) in both places, then `withBounty` as now. Add a test that the two branches use the same risk premium.

### P-3 (major) The ICM lookup stops long before it is solved, then compares with a finished chip solution
`OWN_FLOP_LIMITS` stops at 90 s. K73r, BTN-BB 40bb, bubble, IP after a check:

| Stop | Exploitability | Check / 33 % / 75 % |
|---|---|---|
| 90 s limit (30 iterations) | 1.61 % pot | 45 / 39 / 16 |
| 60 iterations | 0.43 % | 36 / 55 / 9 |

The screen prints these beside the shipped chip frequencies, so up to 16 points of the "ICM effect" is an unfinished solve. The warning line appears (over 1 %), but the comparison stays.
Caveat: the machine was under load (about 5 on 4 cores); an idle fast PC gets further, a phone less far.
**Fix:** for the ICM model allow about 180 s, or offer "Giải tiếp"; hide the "chip X%" comparison while exploitability is over 1 %. Correct "thường 30 tới 120 giây" after measuring.

### P-4 (minor) The sentence above the table can rest on four flops
`takeaway` accepts types with n >= 4. On btn40 the paired flops range from 51 % to 97 % bet, a standard error of about 8 points, as large as the 8-point gap that triggers the sentence.
Examples: hu17 iso "A" (n 4), sb25 iso "Có đôi" (n 4). In the same table btn40 paired boards are bet less than unpaired ones (67 % v 73 %, n 5), where GTO Wizard's 40bb report calls paired boards among the best to c-bet.
**Fix:** require n >= 6 for the sentence, and grey out rows with n < 6 (mono has n 1 or 2 everywhere).

### P-5 (minor) ICM lookup in a bounty event: bounties are left out without a word
`stageGame` uses prizes only. In a PKO the risk premium is then too high (16.0 v 11.6 points at the bubble, 8.3 v 6.4 at the final table on the test table). Docs say so, the screen does not.
**Fix:** with `hasBounty(settings.eventType)` add "Chưa tính bounty: ở giải PKO áp lực ICM thấp hơn, nên chơi rộng hơn thế này."

### P-6 (minor) Run setup: "Ở các chỗ đó" now points at the wrong thing
`TourneyRun.tsx:353`: after "Gần tiền, flop, turn và river hai người cũng được giải và chấm theo ICM." comes "Ở các chỗ đó, cú call cuối… vẫn được chấm", which reads as if near the money only the last call is graded.
**Fix:** put the ICM sentence last, or write "Ở các pot không chấm, cú call cuối…".

### P-7 (minor) "đối thủ ở đây bet theo chip" is no longer always true
`tableHand.ts:635`. Two-player streets near the money are now solved for prizes, also with guessed ranges, so there the villain does not bet by chips and the reason for not grading is wrong. It still holds for three or more players.
**Fix:** use that branch only for rule-of-thumb streets, or say "chưa biết đối thủ có tính ICM không".

### P-8 (minor) "Hay bluff" is hardly visible on the flop when he opened
As BTN at 40bb his c-bet goes from 72 % to 74 % (20bb: 77 to 78). In the BB he is clear: raises against 33 % go from 19 to 30 %, against 75 % from 11 to 25 %. The cause is that solver BTN hands that check are rarely under 42 % equity.
**Fix:** text "…nhiều tay yếu, rõ nhất khi raise và ở turn, river". No change of behaviour, so no flop rebuild.

### P-9 (minor) Doc and comment claims wider than their evidence
- POSTFLOP.md "the c-bet goes from nearly always, mostly big, to about two in three, mostly small" is one flop. Over 30 flops the chip c-bet is 72 % (35 small, 37 big), and on 976 two-tone at 20bb the bubble solve bets **more** (66 to 90 %). Name the board.
- `tourneyRun.ts` credits the tie between tables to TDA. The rules page has Rule 22 (bigger stack after the ante finishes higher, same hand); I found no rule there for two tables. Call it usual hand-for-hand practice.

## Checked and right
- **Size of ICM.** Calling off 36.8bb into 5.9 on the bubble, all at 40bb: 46.3 % on chips, 56.7 % (BTN) and 58.8 % (BB) for prizes. Final table: 56.5 %. A premium of 10 to 12 points is the expected size for equal stacks.
- **Direction.** K73r, the same chip ranges in both: 75 % bets 32 to 22 %, 33 % bets 51 to 62 %, check-raises 23 to 16 %. With ICM ranges: check 17 to 36 %, big bets 32 to 9 %. This is GTO Wizard's "downward drift".
- **Against GTO Wizard's A83r final table** (BTN 40bb, BB 70bb; my payouts differ): big bets fall 41 to 24 % as published. But ours checks more (5 to 23 %) where theirs still bets everything small, and the covering BB raises 12 % in both where theirs goes 10 to 12 %. Not called an error, because the inputs differ.
- **Chip averages, btn40 srp:** c-bet 72 % (published about 75 %); donk 3 % (about 2 %). Boards where a straight is possible are bet least among the connection types (62 % v 74 %), as published. A-high is bet most.
- **`BOARD_TYPES`:** straight test (wheel, AKQ, KQ9), paired and suit types are right, and the sample matches real frequencies (A-high 7 of 30, paired 5, monotone 2).
- **`bounty.later`:** 30bb v 41bb gives 12.6 to 8.5 as TRAINER.md 6.3 says. The drop is smaller in a KO (16.0 to 13.9) than in a PKO (16.0 to 11.6), as it should be. Bounty cash agrees between ICM and chips (3.85 v 3.87bb).
- **Hand review shortcut** (a clear chip fold is not solved again): for a covering stack of 60 to 80bb on the bubble only 0.3 to 0.9 % of hands were wrongly called sure, each worth at most 0.05bb.
- **Bots, BB at 40bb against a 33 % bet** (solver folds 45 %, calls 36 %): station folds 30, calls 63, raises 8 instead of 19; floater folds 21, calls 60; over-folder folds 58. All in the named direction. Short stacks at 10bb: bluffer shoves 92 % (solver 74), station calls 81 (57), folder calls 39 (57).
- **Bubble tie:** equal share of the prizes of the tied places; before hand for hand and in the money one player is out first. Two busts at one table are ranked by stack after the ante, as in TDA 22.

## Ideas
- Split "T trở xuống" into middling (T to 7) and low boards: published reports treat them as opposites for c-betting.
- Name the main size in the sentence ("chủ yếu 33%" / "75%"); on btn40 the paired boards are 58 small to 9 big, which is the real lesson.
- ICM lookup with unequal stacks (who covers whom): most of published postflop ICM advice is about that, and equal stacks cannot show it. `resultWorth` already supports it.

Sources: blog.gtowizard.com (how-icm-impacts-postflop-strategy, flop-heuristics-ip-c-betting-in-mtts, flop-heuristics-for-defending-the-blinds-in-mtts, c-betting-against-icm-preflop-ranges), pokertda.com rules page.
