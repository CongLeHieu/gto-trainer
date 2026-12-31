# CLR-1 — poker-critic

Branch `feat/CLR-1-clear-verdicts` (worktree `/home/user/wt-clr1`, HEAD 55eac29). Scope: B-94, B-95, B-107 and the poker copy in the diff.
Scripts (vitest, run with `npx vitest run --root . <file>` from the worktree):
- `qa/scripts/CLR-1/poker-b94-gap.test.ts`: shipped grid `pf-bb1-ring-o2-s15…s60`, every dealable class at every PFD node. Counts how often best ≠ top EV and how big the gap is, and checks whether measuring the loss against top EV would change grades.
- `qa/scripts/CLR-1/poker-b95-sweep.test.ts`: 4 sites × table sizes 2/6/7/8/9 × field 9…2,000 × every stage (plus `ftBubble`), 20 seeded `fieldSpot` draws each. Checks the stage label, table label, players left and ICM field (`gameFromSettings().others`).
- `qa/scripts/CLR-1/poker-b95-small.test.ts`: players-left and seat ranges for each stage on small fields.
- `qa/scripts/CLR-1/poker-b107-icm.test.ts`: Stars freezeout, 8-max, ICM, 6 seeded solved spots for each stage. Checks whether the new $EV row tells push and fold apart when the verdict states a loss.

## Verdict on the three questions

**(1) B-94: loss measured against the named best. Accept, with the wording fixes in P-1 and P-2.**
- On the shipped grid, best ≠ top EV for 0.9% (15bb) to 5.4% (30bb) of dealable classes.
- The gap is at most 0.045bb at 15bb and 0.049bb at 40–60bb. It is larger only from the pair / SB rules: 0.139bb at 20bb, 0.179bb at 25bb (AA vs a raise: best 3-bet 8bb, top EV all-in), 0.099bb at 30bb.
- I re-graded every wrong, non-tied choice with the loss measured against top EV (loss + gap). Grades would change for 2/50 (15bb), 7/186, 16/336, 31/664, 12/387, 20/509 and 10/433 (60bb). In every case shown the loss sat exactly on the 0.30 Hơi lệch / Sai boundary or the 1.00 boundary.
- Most of those cases are calls capped by `CALL_LOW_CAP` = 0.29, where adding the gap is not meaningful anyway.
- Measuring against the named best is therefore consistent with "the model treats them as equal" and costs at most a boundary flip. Keep it. The verdict already says it ("nên EV mất tính so với Call"). The U-2 Q2s case reads 0.18bb, which is correct under this rule.

**(2) B-95: 9 left in an 8-max event dealt at a 5-handed table. Confirm: this is correct poker.**
- Real 8-max MTTs (GG, Stars) balance 9 players into tables of 5 and 4 until the final table of 8. 9-max events play 10 left as 5/5, and 6-max events play 7 left as 4/3. `drillSeats` gives exactly these numbers.
- "Bubble bàn cuối · bàn 5 người (giải 8-max) · còn 9" is what a player sees at the table.
- The ICM field uses the same players-left number. In the sweep, `others` = playersLeft − seats in 100% of draws (0 mismatches): FT bubble at 8-max has 4 others, 9-max has 5, 6-max has 3. On final-table draws `others` = 0.
- In real fields (100, 500, 2,000), across all stages and sizes, the sweep found no label that contradicts players left:
  - "Bubble bàn cuối" appears only with `left = tableSize + 1`.
  - "Bàn cuối" appears only with `left ≤ seats`.
- The remaining sweep hits are small fields (9–45 entrants), where the money bubble or ITM really is at the final table. "Bubble · 5-max · còn 5" in a 12-runner event is both the money bubble and the final table, so the label is not wrong.

**(3) B-107: bb first, $EV secondary. Not misleading in direction, but the $EV row loses the loss itself (P-3).**
- The bb-equivalent verdict uses the hero's own marginal chip value, which is the right unit for ICM grading. "(tương đương)" stays on the verdict and the `bb-equiv` term is in the table.
- The problem: the old "x% pool = y buy-in" difference is gone, and the new row shows only the two absolute $EVs at 2 decimals. See P-3 for the numbers.

## Findings

### P-1 (major): when the player picks the top-EV action, the verdict still says another action is best and shows "EV mất 0.00bb"
- **Evidence.** `PreflopDrill.tsx:401` takes the `chosen !== best` branch. In the U-2 spot, choosing All-in renders: badge **Chuẩn** + "Bạn chọn All-in; tốt nhất là **Call** — EV mất 0.00bb (All-in có EV cao nhất bảng, hơn Call 0.02bb — mô hình coi là ngang nhau nên không tính mất)."
- That is the wrong-answer template ("Bạn chọn X; tốt nhất là Y — EV mất …") wrapped around a 0.00 loss, under a "Chuẩn" badge. Reading only the bold word, a player concludes the jam was wrong, which is exactly what the spec forbids. The tail alone (unit-tested) is fine; the sentence around it is not.
- This happens for every class where best ≠ top (309–644 classes per depth, see above) whenever the top action is picked.
- **Fix.**
  - When `ans.top === ans.chosen`, or more generally when `lossBb === 0`, use the "correct" template: "All-in là lựa chọn tốt nhất với Q2s (EV cao nhất bảng, hơn Call 0.02bb; mô hình coi là ngang nhau và dạy Call ở độ sâu này)."
  - Drop "tốt nhất là **Call**" and "EV mất 0.00bb" there.
  - Add a render test for this case (the existing test only covers `pfdTopNote`).

### P-2 (major): "nhưng đặt cả stack" is given as the reason at 15–25bb, where the deep-jam rule did not fire; also "cao hơn 0.00bb"
- **Evidence (shipped grid).** The note says "All-in … nhưng đặt cả stack" in 29 cases at 15bb, 155 at 20bb and 186 at 25bb. In all of them the name came from the general rule (`BEST_TIE_BB` 0.05: within 0.05bb, the most-played action is named best). The deep rule needs stack ≥ `DEEP_JAM_BB` 30, or ≥ `SMALL_PLAY_BB` 20 for SB / TT+ vs a raise.
- At 15–20bb the jam is the standard play. "But it puts in the whole stack" teaches risk-aversion the EV already prices: chipEV has no variance cost, and ICM EV already contains the stack risk. Calling it a reason is wrong poker.
- The reviewer's sweep (`qa/scripts/CLR-1/reviewer-topnote.test.ts`) found 487 of 1,111 notes with a gap < 0.005bb, rendered "EV cao hơn 0.00bb". My run shows the same, e.g. 15bb vsRaise K9s "(Call EV cao hơn 0.00bb …)".
- **Fix.**
  - Say "đặt cả stack" only when the deep or small-play rule chose `best`. Expose which rule fired from `preflopReport`, e.g. `bestRule: 'top' | 'played' | 'small'`.
  - For the general rule, say "(X EV cao hơn 0.03bb; solver chơi Y thường hơn, mô hình coi là ngang nhau)".
  - Under the deep rule, give the honest reason: "chênh lệch nhỏ hơn sai số của mô hình; ở stack sâu bài học là cách chơi nhỏ hơn".
  - Suppress the note when the gap rounds to 0.00.

### P-3 (minor): ICM push/fold. The $EV row often cannot show the loss the verdict states
- **Evidence** (`poker-b107-icm.test.ts`, Stars 1,000 players, pool 1,000 buy-ins, 8-max, ICM). Among verdicts with a loss of 0.05–0.30bb (Hơi lệch), the push and fold $EV are shown with identical buy-ins in 37 of 159 mid-stage cases (23%), and identical % pool in 155 of 159 (97%). Bubble: 43%, ITM: 60% identical % pool.
- Example, mid stage, 488 left: Q4s push, "mất 0.17bb (tương đương)", while the row shows "push 0.28 buy-in (0.03% pool) · fold 0.28 buy-in (0.03% pool)". The real difference is 0.0098 buy-in.
- For losses ≥ 0.30bb the buy-in values always differ, but % pool is still identical in 51% of mid-stage cases.
- A student checking the bb verdict against "the real money" sees no difference, which undermines the ICM lesson that $EV is the ground truth.
- **Fix.** Add the difference to the same muted row with `fmtBuyIns` (3 significant digits below 0.01): "$EV push 0.28 · fold 0.28 buy-in · chênh −0.0098 buy-in (−0.001% pool)". Or show % pool with 3 decimals. The bb verdict stays first.

### P-4 (minor): "3-max", "5-max" or "8-max" for a short-handed final table of a larger event
- **Evidence.** Sweep: "Bàn cuối (final table) · 3-max · còn 3" and "Bàn cuối · 8-max · còn 8" for 9-max events, from `spotTableLabel` → `tableLabel(seats)` when one table is left.
- "N-max" names the table format (seats available), not the players sitting. A 9-max event's final table with 3 left is "3-handed", not a "3-max" game.
- B-95 fixed this wording only for the split-table case.
- **Fix.** Whenever `seats < tableSize`, use the same form as the split case: "bàn 3 người (giải 9-max)", or "3 người (FT giải 9-max)". Keep "N-max" only for a full table.

### P-5 (minor): FT-bubble ICM field at the average stack
- **Evidence.** At 9 left (5/4) the 4 players at the other table are modelled at the stage average (4 others, average stack). On a real FT bubble everyone can see the other table's stacks, and a 2bb stack there changes the hero's ICM pressure a lot. The approximation is honest and covered by `ICM_STATIC_NOTE`, but the header does not say the other table's stacks are assumed.
- **Fix.** Add one muted line under the header on FT-bubble spots: "4 người ở bàn kia: giả định stack TB Xbb". It can reuse the MultiPushFold "người ngoài bàn" wording.

## Copy checked, no finding
- "EV mất /100 QĐ", "Accuracy N/100" and "quyết định" instead of "tay" are correct and unambiguous.
- Satellite verdict: unchanged meaning (a share of one seat, then bb at the average chip value).
- Preflop Study teaser "postflop ước lượng, một người theo, chipEV" (or "ICM bàn stack đều") states the three model limits correctly.
- The moved B-ID text in `docs/PREFLOP.md` keeps its numbers. I did not re-measure them in this round.
- "còn 9/1,000 người" and "1,000" grouping are correct, and there is no "27.888 buy-in" left (`fmtBuyIns(27.888)` = "27.89").

## Ideas
- FT-bubble spots: let the player set or see the other table's stacks (shortest stack at the other table is the key ICM input). Even a "short stack at the other table: yes / no" preset would teach the hand-for-hand dynamic.
- Preflop drill: when best ≠ top, offer a one-tap "Xem EV cả hai" showing the two EVs, their frequencies and the model-error band, so the tie is something the student sees rather than reads.
- Session report: show the share of graded decisions that landed in a "model tie" (best ≠ top), so students know how much of their score rests on the tie rule.
