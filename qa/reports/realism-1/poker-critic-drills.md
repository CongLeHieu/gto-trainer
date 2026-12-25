# Realism 1, poker-critic: drills, tournament run, preflop, import, ICM, settings

Scripts: `qa/scripts/realism-drill.mts run|spots|pre`, `qa/scripts/realism-drill2.mts` (`node node_modules/vite-node/dist/cli.mjs <file>`).
Sample: 8 full runs (261 hands, chipEV, hero plays the solver's frequency, auto-fold on = default), 6,000 push/fold spots, every
usable preflop node at 8-max 15-60bb, one constructed import hand. UI statements come from reading the components, not from a browser.
None of the fixes needs `public/flops` solved again.

## Findings

### P-1 (critical) Tournament run: a blind who is all-in is eliminated without a showdown when two others get all-in
- **Repro** (`realism-drill2.mts`, first block): BTN 10bb, SB 12bb, hero BB 1.5bb, BB ante 1. Hero is all-in on blind + ante with AA. BTN shoves 76s, SB calls AKo, board A 9 5 2 J.
- **App:** final stacks 0 / 23.5 / 0, log "Bạn (BB) bị loại (hạng 3)". His cards are never compared. The same happens to a villain.
- **Real poker:** the BB wins the main pot (3.5bb here); BTN and SB play a side pot.
- **Cause:** `resolveHand` stops at the first caller, before the forced BB; `showdownStacks` then takes his blind as folded money.
- **Frequency:** not seen in the 261 simulated hands (4 of them had a stack under 1bb). Needs a blind all-in on his post plus a shove and a call.
- **Fix:** in `resolveHand`, keep forced blinds in the hand and settle main + side pot (at most 3 players). The solver can keep its one-caller model. Add a regression test.

### P-2 (major) Tournament run: the app plays most real decisions for you, including all-ins for the tournament
Same complaint as the auto-check on the flop.
- **Measured:** 225 hero decisions. Asked: 79 (35%). Clear folds: 46. Played by the model: 100 (44%): 46 "stack > 20bb", 43 "open UTG-CO > 12bb", 11 "effective > 20bb".
- **All-ins:** the model put the hero all-in 22 times without asking. 3 of his 7 bust-outs came on such a hand.
- **Examples:** case 2 (field 200, turbo, seed 2) hand 9 CO 20.3bb KQo shoved for him; hand 12 LJ 40.2bb A9s open-shoved.
- **Screen:** hands the model shoves / calls show "mô hình chơi thay bạn"; hands it folds are skipped (log only). The Setup text says "bạn shove / call / fold khi tới lượt", which is not what happens.
- **Real poker:** a 15bb UTG stack can fold, min-raise or shove, and it is his choice.
- **Fix now:** always ask. Outside the push/fold zone, give Shove / Fold unscored with the note "ngoài vùng push/fold, không chấm". Correct the Setup text. **Later:** a min-raise from the 15-60bb preflop solution.

### P-3 (major) Tournament run: no decision after a shove and a call
- **Measured:** in 30 of 261 hands the hero sat behind a shove and a call and was folded without being asked. Case 3 (6-max, bubble, 10bb, turbo, seed 3) hand 21: hero BB 25.1bb with KK, HJ shoves, CO calls, KK folded for him.
- **Screen:** the hand is skipped. The model notes say "tối đa một người call", which does not tell him KK was folded.
- **Real poker:** he may call or re-shove over the top. Folding KK there would be a clear mistake.
- **Fix:** ask Call / Fold, unscored, with a 3-way showdown and side pots (shares the P-1 code). At the least show the hand and say the model has no overcall.

### P-4 (major) Preflop drill: no Call against an open unless you are the BB, and the substitute is graded "Chuẩn"
- **Measured:** all 147 usable "gặp open" nodes outside the BB (21 per stack, 15-60bb) offer only Fold / 3-bet / All-in (some only Fold / All-in).
- **What it teaches at 40bb, BTN vs UTG 2bb open:** 100% 3-bet to 6bb with 99, 77, AQs, AJs, KQs, JTs. 77: 3-bet +0.44bb vs fold. BTN vs CO: 55 is 100% 3-bet.
- **Real poker:** flatting in position with these hands is standard at 40bb; it is the main missing option in the app's most-played range of stacks.
- **Screen:** the note "Mô hình: chỉ BB được call open" is shown, but Cấp 2-4 deal these spots and grade them, so a student is rewarded for 3-betting 77 into UTG. (Cấp 1 leaves them out.)
- **Fix now:** use the Cấp 1 rule (`basicNode` for `vsRaise`) at every level; keep the other seats opt-in under Tự chọn, with a stronger warning. The same model limit distorts "vs 3-bet" / "vs 4-bet" pots between non-BB seats. **Later:** add the flat to the preflop tree (new preflop grid; a new grid may in turn call for a flops rebuild).

### P-5 (major) Tournament run: blinds can rise 2-2.7 times in one level
- **Measured:** 8 of 18 level changes were above x1.5, maximum x3.0. With the hero folding every hand (`realism-drill2.mts`): seed 6 (final table, 15bb, regular) x2.67 at hand 20, hero 4.5bb to 1.7bb. Seed 4: x1.89 then x2.25. A turbo run (seed 2) ended at x16.5 after 6 level-ups; x1.25 a level would be x3.8.
- **Real poker:** levels rise about 15-35%, on a schedule known in advance.
- **Screen:** Setup says "nhiều hơn nếu cần", but not the size, and the next level is not shown.
- **Fix:** cap a level at about x1.5 and let the average drift, or shorten the levels as players bust. Show the next blind ("mức sau: x1.25").

### P-6 (major) "ITM" is dealt before the money in Sit & Go and small fields
- **Measured** (`withStage(..., 'itm')`): SNG 8 players, 3 paid: 8 left. 18 players, 4 paid: 10 left. 45 players, 7 paid: 10 left (11 at 9-max). The drill then reads "ITM (vừa vào tiền) ... còn 10/45 người, 7 giải được trả".
- **Reach:** Cấp 3 deals this stage. The settings preset also feeds the ICM tab and Study.
- **Real poker:** 10 left with 7 paid is before the bubble; the ICM pressure is of another kind.
- **Cause:** `defaultPlayersLeft` uses `max(tableSize + 2, 0.75 x paid)`; `playersLeftRange` falls back to it when its range is empty.
- **Fix:** cap ITM at the paid places, and disable the stage where in-the-money equals the final table (small fields).

### P-7 (major) No pot and no price on any drill or run table
- **Observed:** the push/fold drill, the preflop drill and the run show stacks and the shove size, but no pot, posted blinds / antes, or amount to call.
- **Real poker:** the pot and the call price are what a player reads first, and call / fold is a pot-odds decision.
- **Also:** push/fold and run stacks are before blinds and antes, while the preflop drill shows them after the ante. A 10bb BB with a 1bb ante is "10bb" in one drill and "9bb" in the other.
- **Fix:** one line, "Pot X bb, cần call Y bb (cần Z% equity theo chipEV)", from `posts()`; the same stack convention everywhere.

### P-8 (minor) Hand import says 3-bet spots have no solution, but the app has one
- **Repro:** CO opens 2bb at 40bb, BTN 3-bets to 6bb, hero folds AQs. The open is planned for scoring; the fold returns "Gặp 3-bet trở lên: chưa có lời giải (đang làm cây 4-bet / 5-bet)".
- **Conflict:** the preflop drill already deals and grades "gặp 3-bet" up to 5-bet shove.
- **Fix:** correct the text now; then map one-raiser 3-bet pots to the `vs3bet` / `vs3betJam` nodes.

### P-9 (minor) A PKO event is played without bounties in the run
- **Observed:** the default event is PKO, and the run plays it as a freezeout. Setup, the model notes and the result say so.
- **Real poker:** bounties widen calls when you cover, so calls graded "Sai" may be right in the event the player chose.
- **Fix:** repeat the notice next to the grade in a bounty event, or default the run to freezeout by name.

## Checked and correct
- **Run bookkeeping (261 hands):** no duplicate cards, chips conserved in every hand, prize matches the place, no seat posted the BB twice in a row, and last hand's BB always posted the SB. No dead button (stated in the notes).
- **Push/fold spots (6,000):** the generator returned a valid table every time, no stack under 2bb, never more seats than players left. The GG default bubble is 151-165 left with 150 paid.
- **Preflop nodes:** no raise under the minimum or over the stack; fold is never offered to a BB who can check; seat order and prompts read correctly in the 28 printed spots.
- **Numbers:** ICM 50/30/20 = 0.3839 / 0.3275 / 0.2886. HU 10bb without ante: push 58.7%, call 37.3% (reference about 58 / 37).
- **Glossary:** I read the 26 entries and found no wrong statement.

Not tested: browser behaviour, ICM-mode runs, equity spot checks, custom drills beyond reading the code.

## Ideas
- Show the next pay jump and the shortest stacks during the run.
- Show blinds in chips (for example 1.000 / 2.000 / 2.000) beside bb.
- Glossary entries for pot odds, 3-bet / 4-bet, limp, flat, side pot.
