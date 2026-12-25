# UX-2: poker-critic

Scope: poker content of `git diff origin/main...HEAD -- src` plus the emails and share image. No solver logic changed. Code read, one probe run (`npx vite-node qa/scripts/ux2-poker-probe.mts`), `og.png` viewed. Not checked in a browser; full test suite not run.

**Verdict: no critical. 1 major, 6 minor.**

## Findings

### P-1 (major) Opponent shove range now says "fold" for something that is not a fold
`src/components/StudyTab.tsx:474` (`action='shove'`), legend from `src/components/RangeGrid.tsx:38-39`.
Facing a shove with players in between, the grid holds P(opener shoves AND everyone between folds), not the shove frequency. The new legend names the rest of each cell "fold", and the detail line reads "AA: shove 60%".
Measured, 6-max, BB ante, BB facing a UTG shove at 10bb: UTG shoves AA, KK, 77 and A5s 100%; the grid shows 59.9%, 52.6%, 49.2%, 54.3%. At 15bb AA shows 73.2%. A student would conclude that UTG folds AA 40% of the time. The note above the grid gives the right definition, which the legend contradicts. The numbers are old; the wrong label is new.
Fix: when `between` is set, use a legend such as "shove và tới lượt bạn (độ rộng = xác suất)" / "không tới tình huống này", and the same words in the cell name. Keep shove / fold when nobody is in between.

### P-2 (minor) "Màu càng sáng, chơi được ở stack càng sâu" fails for starred hands
`src/components/NashChart.tsx:235`; comment `src/lib/nashChart.ts:305`.
The colour encodes the largest S with the hand played at EVERY stack ≤ S. Over the 16 shipped charts, 561 of 65,234 cells are starred; 428 of those have an island in a lighter bin than their colour, and 36 are dark (S ≤ 8) but played again up to 20bb. Example: 7-max no ante, UTG A5s is coloured 5.5–8 but is shoved at 13–20bb. The star and the foot list limit the damage.
Fix: "màu càng sáng, chơi liên tục tới stack càng sâu · * còn chơi ở stack sâu hơn (xem danh sách)".
Bins are correct: they cover the 0.5bb steps without gaps, and "20+" matches the text.

### P-3 (minor) Glossary "grades" omits the timeout floor
`src/lib/glossary.ts:23`.
"Chuẩn = hành động EV cao nhất" has an exception: a timeout is at least Hơi lệch, even when the auto-fold is the best action (EV mất 0.00). The preflop drill explains it at the answer (`PreflopDrill.tsx:380`), but tables show only "hết giờ: Fold", Hơi lệch, 0.00.
Fix: add "Hết giờ: ít nhất Hơi lệch, dù EV mất bằng 0."

### P-4 (minor) Tourney run's scoring text omits the mixed-hand rule
`src/components/TourneyRun.tsx:490` (old gap, line edited here).
It says only Ổn < 0.05bb, but `gradeOf` also gives Ổn up to 0.3bb when the solver plays the action ≥ 25%. The other two drills say so.
Fix: add "hoặc tay hỗn hợp", as in `DrillTab.tsx:356-357`.

### P-5 (minor) Share image shows a range no player would accept
`scripts/brand-images.cjs:35`, `public/og.png`.
KJo and ATo are lit while QJs is dark, as are KTs and JTs. A solver opening or shoving range does not take KJo while leaving out KTs. The code comment says the pattern is made up, but the viewer cannot know, and this is the first image a poker player sees.
Fix: light a plausible set, e.g. all suited cells and pairs shown, AKo–ATo, KQo, KJo; dark KTo, QJo, QTo, JTo.

### P-6 (minor) Same action, different legend wording and order
`RangeGrid.tsx:39` and `StudyTab.tsx:294-296`: "shove", then "fold". `src/components/PreflopStudy.tsx` Legend: "Fold", "Raise", "All-in" (solver order). The comment in `HandGrid.tsx` ("same swatches, order and wording everywhere") is not true. Colours do agree: all-in / shove pink, call green, raise orange, fold slate.
Fix: one order (fold last) and one capitalisation. Keeping "shove" for push/fold and "All-in" for preflop is fine. Also say "độ rộng = tần suất" on the shove / call grids, as Ranges does.

### P-7 (minor) Leftovers of the rename
- Broken comments, placeholder inserted literally: `src/components/DrillLevelUi.tsx:38`, `src/components/DrillStatsLine.tsx:46`.
- Old names in `README.md:11` and `docs/TRAINER.md:25,53-54,71`. No old name is left in UI text except the glossary's intended English equivalents.

## Checked, fine
- Grade names come from `GRADE_LABELS` / `GOOD_LABEL` on every screen (drill, preflop drill, reports, tourney run, hand history, level rules). Thresholds and database ids unchanged.
- Mixed hands: "Ổn" for a ≥ 25% action losing < 0.3bb is sensible and does not call it an error. "Hơi lệch / Sai / Sai nặng" keep the severity order; Sai and Sai nặng share a colour but differ in name and shape.
- Timeouts: push/fold takes the worse-EV action, preflop auto-folds; both texts say so and match the code.
- Approximation labels still present: drill mini grid, Nash chart assumptions, preflop scoring limits, tourney run.
- Emails: no poker or "GTO" claims. Drill history (push/fold and preflop) and ranges do have account tables, so the sign-up promise holds.

## Ideas
- In feedback for "Ổn" on a mixed hand, say why: "solver chơi hành động này 35%".
- For starred Nash cells, a small corner mark in the colour of the deepest island.
