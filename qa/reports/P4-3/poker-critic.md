# Poker critic, round P4-3

Scripts: `qa/scripts/P4-3/poker-ranges.mts`, `poker-line-freq.mts`, `poker-ev-noise.mts`, `poker-dead-ends.mts`.
No critical finding. Rust noise was measured on the lab's river and turn samples; the flop was not measured.

## Correct
- Action EV: `v / compat + x[hero]` gives fold = 0 and pot + bet for the nuts (read in the code; covered by the branch's tests, not re-run here).
- Pot, stack and seats in the spots checked, 1 bb BB ante: BTN v BB 30 bb SRP 5.9 / 26.8 (BB's live stack is 29 after the ante);
  BTN v BB 60 bb 3-bet pot 19.5 / 50, 4-bet pot 41.5 / 39; HU 30 bb 5.4 / 26.8 with the SB in position.
- `oopRaised`: right in all 11 spots printed (for example BB 3-bet v BTN true, SB open v BB true, BTN 3-bet v CO false).
- 2 % trimming removes 0.14 % or less of the range (BTN open, BB call at 30 and 60 bb); text round trip error is at most 0.005.
- Main lines look plausible: BB flats 39.5 % v BTN at 30 bb with the jamming hands missing, 23.5 % v UTG.

## Findings
### P-1 (major) The 3 % pot noise statement fails where the opponent rarely takes the line
Difference in per-action loss, lab target v a target 15x tighter, % of starting pot:

| Sample, opponent reach at the node | p50 | p90 | p99 | above 3 % |
|---|---|---|---|---|
| river, >= 5 % | 0.24 | 1.96 | 23.65 | 5.5 % |
| river, 0.5-5 % | 0.26 | 7.04 | 46.62 | 23.2 % |
| river, < 0.5 % | 0.31 | 5.27 | 25.04 | 13.3 % |
| turn, >= 5 % | 0.28 | 2.19 | 6.90 | 6.8 % |
| turn, < 0.5 % | 0.43 | 19.97 | 44.00 | 40.7 % |

At the turn node after a bet the solver makes 0.00 % of the time, p90 is 39.8 % and the maximum 109 %. Part of this can be different
equilibria off the path rather than unfinished convergence; for a grade the effect is the same. A loss over 3 % at the lab target and
under 0.5 % at the tight one occurred 33 times over both samples, 15 of them at nodes under 0.5 % reach.
`docs/POSTFLOP.md` (99th percentile up to 8.6 %) and `docs/BOTS.md` do not mention reach.
**Fix:** show the opponent's reach at the node; under about 5 % replace the noise line with a warning, for example "Đối thủ hiếm khi đi
đường này (x%): EV chỉ để tham khảo". State the same condition in both docs; T-11a should not grade such nodes, or re-solve from them.

### P-2 (major) Lines that almost never happen are filled as normal ranges
Scaling to a top weight of 1 hides the real frequency (share of all hands, before scaling):
- SB v BB 30 bb 3-bet pot: BB 3-bets small 0.26 % (no hand above 7 %), jams 24 %.
- CO v BTN 50 bb 4-bet pot: CO 4-bets small 0.01 % (no hand above 3 %).
- BTN v BB 60 bb 4-bet pot: BTN 4-bets small 0.27 % (no hand above 14 %).
- CO v BTN 20 bb 3-bet pot: BTN 3-bets small 1.28 %.

The resulting range is mostly solver residue, yet the panel reports a normal fill.
**Fix:** return the unscaled frequency from `preflopSpot`, show it in the note, and warn below about 0.5 % of hands or a top weight below 0.2.
Bots should not start hands from those lines.

### P-3 (minor) SB opens 1 bb larger than the "Cỡ open" chosen, unlabelled
SB v BB with "2.2 bb" uses 3.2 bb (pot 7.4). `PreflopStudy.tsx` states this; the new panel does not.
**Fix:** when the opener is the SB at 3+ players, add "SB open 3.2 bb".

### P-4 (minor) "Chọn stack lớn hơn" can be impossible
The grid stops at 60 bb. SB v BB has no 4-bet pot there with a 2.2 bb open and BB ante (nor at 2.5 bb; it does at 2 bb).
**Fix:** at the largest stack, say that this pot is not in the shipped solution.

### P-5 (minor) Deep single-raised pots cannot get all-in with the filled sizes
By calculation: BTN v BB 60 bb, pot 5.9, bets of 50 / 66 / 66 % put in 28.8 of 56.8 bb without a flop raise; later raises and all-in are off.
This undervalues the nuts and draws to them. The panel does not say that filling also resets the sizes.
**Fix:** at high SPR add a later raise or all-in, or show a note; mention the size reset.

## Ideas
- Smaller c-bet sizes (25-33 %) by default in 3-bet and 4-bet pots.
- Per-combo EV inside a class: the class average hides flush-draw combos that prefer another action.
