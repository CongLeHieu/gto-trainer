# Poker critic: B-45b (preflop drill levels, RNG, timeout)

Measured on the shipped grid with default settings (2x open, 1bb BB ante, chipEV), 6-max and 8-max:
`node node_modules/vite-node/vite-node.mjs qa/scripts/b45b-poker-probe.mts [tableSize]` (new) and `b45b-probe.mts`.
Nothing here was compared with a commercial solver; "real strategy" remarks are coaching judgement and marked as such.
No critical finding.

## Findings

### P-1 (major) Cấp 1 drops the premiums wherever raise and all-in are close, so BB defence teaches "never 3-bet"
`clearByAction` needs one action at >= 98% and a 0.3bb gap to every other action. For big hands raise and all-in are nearly
tied, so the hand is dropped although "never fold, never flat" is the clearest lesson there is.
- BB vs UTG 30bb, 6-max: AA is raise 67% / all-in 34%, EV 10.36 / 10.37, call 4.37. KK, QQ, AKs, AKo, JJ are the same type. None is dealt.
- BB at 25 and 30bb: no clear raise or all-in vs any opener except vs SB at 25bb. Only call and fold are dealt.
- BTN RFI 25bb: 40 classes missing (AA, AKs ... 33). The clear raises left are KK K8s QQ JJ K9o A4o A3o A2o.
- SB RFI: 68 / 58 / 49 classes missing at 25 / 30 / 40bb.
- BB vs BTN 40bb: 3-bets dealt are AJs ATs 77 66, while AA, KK, QQ and AKs are not.

TRAINER.md 6.1 ("The BB's 3-bets are never clear") is also wrong: at 40bb they are clear (vs UTG 6-max: AQs QQ JJ TT 99), and vs SB
at 25bb all-in is clear for 24 classes.

Fix: also count a hand as clear when raise + all-in >= 98% and fold and call each lose >= 0.3bb. Deal it under its best aggressive
action. At Cấp 1 accept either aggressive action as at least Correct, or require their gap to be < 0.05bb (`EV_TIE_BB`). Correct the
docs sentence. Add a test: AA is dealt in BB vs UTG at 30bb.

### P-2 (major) Cấp 1 teaches the SB's raise-or-fold model as "tay rõ ràng"
The level excludes non-BB defenders because "3-bet or fold" is a model artefact. SB RFI is the same kind of artefact (no limp) but stays in.
- Clear SB raises: Q5o Q6o K2o K3o Q2s at 30bb, plus J8o at 40bb. SB open + all-in is 60.7% of hands at 25 and 30bb.
- Judgement: with a BB ante at 25-40bb these are mainly limps in real strategy.
- The SB spot does show "SB không limp trong mô hình này". BB vs SB shows no note (`pfdNotes` = []), although its calls (K2o, Q5o)
  and jams answer that no-limp range.

Fix: leave SB RFI and BB vs SB out of Cấp 1 (bring them in at Cấp 2 with the note), and add a note to BB vs SB, e.g. "Mô hình không cho
SB limp, nên range open của SB khác thực tế."

### P-3 (minor) Timeout feedback contradicts itself
Fold on timeout, real EV loss, grade at least Inaccuracy: sound and fair. The text is not:
- When fold is best: badge Inaccuracy, "Hết giờ, tự fold. Fold là lựa chọn tốt nhất với X", 0 EV lost, no reason given.
- Otherwise: "Bạn chọn Fold", which the user did not do.
- The rule differs from push/fold, where a timeout counts as the worse-EV action. Same "Cấp 4", two rules.

Fix: "Hết giờ, tự fold. Fold cũng là lựa chọn tốt nhất, nhưng hết giờ tính ít nhất Inaccuracy." / "Hết giờ, tự fold; tốt nhất là ...".
State the push/fold difference in the mode note, or align the two drills (fold is the better rule).

### P-4 (minor) Rare spots are over-dealt at Cấp 2-4
`drawUnit` picks the kind uniformly, then a node.
- Facing an open shove has 13 usable nodes, 10 of them at 15bb, but is 1/4 of Cấp 2. "Mọi mức stack" is not true for it.
- 4-bet and 5-bet shove spots (50-60bb only; 18 + 12 nodes at 6-max; 5-bet shove has 218 dealable classes) are 1/4 of Cấp 4.
- Facing an open: the BB is 5 of 15 nodes at 6-max and 7 of 28 at 8-max, so from Cấp 2 most defence spots are the no-flat seats that
  Cấp 1 avoids as an artefact (the note is shown).

Fix: weight the kinds (RFI and vs open highest, 4-bet / 5-bet lowest) and give the BB about half of the vs-open deals. Change the Cấp 2
text to "15-60bb (open shove chủ yếu ở 15bb)".

### P-5 (minor) "Tay thuần" is shown for hands the table lists as split
21 classes at 6-max and 38 at 8-max have two or more actions at >= 10% but a gap >= 0.3bb. Example: 44, UTG vs 3-bet at 25bb, fold 10 /
call 33 / all-in 57, labelled "Tay thuần (RNG không áp dụng)". Excluding them from RNG is right; the label is not.

Fix: for these, "RNG không áp dụng: các hành động chênh EV >= 0.3bb, tần suất solver chưa hội tụ".

## Checked and fine
- Bands: every dealable class in every usable node (6- and 8-max) ends at 99, and obeying the roll is always tagged followed. The order all-in,
  raise, call, fold is a sound convention; dropping actions < 10% and rescaling is reasonable.
- Obeying the roll costs a grade below Correct on about 1% of rolls (25 of 2,656 mixed classes, roll-weighted, 6-max). The promotion gate
  already counts those as good, and the RNG note says grading is by EV and frequencies are approximate. Honest.
- RFI fold / raise lists for UTG to BTN and BB call / fold lists vs UTG to BTN look sound, apart from the P-1 gaps.
- Stack and mode progression is sensible; 15 s and the 9 s median gate are reasonable.

## Ideas
- Cấp 1 to 2 is a big step (0% to 60% close hands, all stacks, two new kinds). A 30% start, or 20-40bb first, would smooth it.
- After a mixed hand, show the bands as one line ("0-41 3-bet, 42-99 call") next to the roll.
