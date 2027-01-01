# RD-1 realism check (look-only change, commit befb98b)

Verdict: no critical or major finding. 4 minor findings. No option lost, no hint at the right answer among the action buttons.

**Engine unchanged (read from `git diff origin/main...HEAD`).** In `src/lib` only `nashChart.ts` changes: bin colours, the `ink` flags and the ink of an empty cell. Bin bounds and labels are the same. `crates/`, `public/preflop`, `public/flops` and the drill, play and grading logic are untouched. Component changes are colours, the name, the logo and one legend sentence.

**How it was checked.** Build at http://localhost:4175. A script made 126 decisions (push/fold 17, Preflop 15–60bb resteal 15, Gặp shove và call 11, Đấu bot 31, Giải tay đôi 32, Chơi cả giải 20: 2 at 10bb, 18 at 40bb) and compared the computed style of every enabled action button before each click. I played one hand of Giải tay đôi to the flop by hand with `table.cjs`, and read screenshots of each screen (desktop; phone for Preflop and Đấu bot).

| Decision type | At a real table | In the app after this diff | Verdict |
|---|---|---|---|
| Push/fold, first in | fold, limp, raise, all-in | Shove / Fold (SB: Không shove), note beside the buttons for SB | same as before; buttons identical |
| Preflop 15–60bb (open seen on screenshots; facing an open, 15 decisions) | fold, limp/call, any raise, all-in | Fold, Call, Raise or 3-bet, All-in, note about limp | same; buttons identical |
| Gặp shove và call | fold, call, all-in over | Call, All-in lại (when covering), Fold | same; buttons identical |
| Đấu bot, Giải tay đôi | fold, check, call, any bet or raise, all-in | same options, own size after the flop is dealt, note preflop | same; buttons identical |
| Chơi cả giải, short | fold, call, all-in | Call, All-in lại, Fold | same; buttons identical |
| Chơi cả giải, 40bb | all, free size | Fold, Call, Raise, All-in, Check, two bet sizes, own size and shortcuts | same; buttons identical |

"Identical" = same background, text colour, border, weight, font size and opacity: 0 of 126 decisions had a difference. The own-size row is lighter than the fixed options, as it is a form.

| What must stay readable | Result |
|---|---|
| Seat states | word always present; shove, call, open words 5.8–6.2:1; hero tinted with a thick blue edge; fold faded (R-3) |
| Dealer button | round white D with a dark edge, clear beside the seat name (Đấu bot, Giải tay đôi, Chơi cả giải 40bb) |
| Hidden cards | blue striped backs, not mistaken for a face-up card or an empty board slot |
| Suits | four colours plus symbols, 4.5–18:1 on the card |
| Legends | match the cells in Lời giải push/fold and preflop, ICM comparison marks, Nash chart, Heads-up, Sau flop (strategy and range left). "màu càng đậm … stack càng sâu" is right for the new ramp |
| Words about colour | no remaining UI sentence names the old colours |

## Findings

**R-1 (minor) The heaviest button on the Preflop drill is "Chia lại", not an option.**
Luyện tập > Preflop 15–60bb > Bắt đầu drill (desktop). While a hand waits for an answer, "Chia lại" is solid blue and all actions are outlines; after the answer there are two solid buttons ("Chia lại" and "Tiếp"). The Push/fold drill shows the same button as an outline. The class is old, but the actions were filled before, so the imbalance comes from this diff. It does not point at an answer.
Fix: drop `primary` from that button while a hand is running (`src/components/PreflopDrill.tsx:153`), as `DrillTab.tsx:370` does.

**R-2 (minor) Small changes in the difference grid look like "no change".**
Tra cứu > Lời giải > So sánh chipEV ↔ ICM (BTN 10bb): 96s +1, 98o +1, 75s +2. An unchanged cell is the grey-blue fold colour `#CFD7E1`; a small "more" cell is pale blue. Computed contrast between the two is 1.06 at +1%, 1.03 at +10%, 1.18 at +25% (before: 1.11, 1.29, 1.65). Brown has a different hue and reads better. Only the small number tells a +10% cell from an unchanged one, and the legend has no entry for the neutral colour.
Fix: a neutral without blue for unchanged cells (for example the panel white) in `DiffGrid`, `src/components/StudyTab.tsx:405`, plus a legend entry "không đổi".

**R-3 (minor) Seat states are fainter than before.**
Every table with seats. Folded seat text is about 3.5:1 (before about 4.0). Borders against the seat: open 1.9, all-in 2.6, call 2.9 (before 6.9, 5.1, 4.5). The bold coloured word carries the state, so nothing is lost, but at a glance the raiser stands out less.
Fix: use the `-ink` colours for these borders (5.8–6.2:1) and raise the fold opacity in `src/styles.css`.

**R-4 (minor, code comment only) Old colours in a comment.**
`src/components/IcmTab.tsx`, above `bfColor`: "red as the bubble factor grows … green below 1". It is brown and blue now.

## Seen, not counted
Chơi cả giải: the chosen button of a turn that is "không chấm" gets the same blue ring as a "Chuẩn" answer. Before this diff it was the green of "Chuẩn", so this is older than RD-1. A neutral ring would be more honest.

## Not checked
- Sau flop with an all-in option, two players all-in with side pots, PKO bounties on seats, custom drills, Soi hand, Equity results, a Range grid with a loaded range.
- Most play was scripted, one hand by hand; not the 10 by hand of the usual method. Poker numbers were not re-verified, because no poker code changed.
- Colour-vision simulation; the contrast figures are computed from the CSS values.
- The test suite.
