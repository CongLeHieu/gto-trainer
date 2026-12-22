# B-81 poker-critic: Ranges "Nạp từ Preflop 15–60bb" / "Nạp từ Nash chart"

Worktree `/home/user/wt-feat-b81-range-import` (branch `feat/b81-range-import`, head 1c7e7d7). Read-only audit. I ran the
measurements as vitest scripts against `src/lib` and the shipped grid `public/preflop/76e8e12981/` and the shipped charts.
The scripts are in the session scratchpad, not in the repo. No browser run: the `b81-tester` script already covers the
DOM flow, and every poker number below comes from the same lib calls the form makes.

## Verdict
The import maths is correct. No critical findings.
- **Weights equal Study.** I checked every node (RFI from each opener, vsRaise and vsJam for every responder) at 8-, 9-,
  6-max and HU, stacks 15/20/25/30/40/60, BB ante 1bb, open 2.2bb.
  - The "Defend"/"Open" option's `picks` equal the node's non-fold actions in every case (0 mismatches). So BB-only call
    and 3-bet availability (`preflopSizes(...).threeBet[hero] !== null`) match the solver's infosets exactly.
  - Grid % combos vs Study "100 − Fold %": largest gap 0.108 points (HU 40bb, BB vs SB shove: 21.09 vs 20.98). The spec
    allows 0.6.
  - `parseRange(rangeToString(w))` round-trips exactly for every imported range.
- **Nash in/out is correct.** I rebuilt `chartRangeAt` independently (`value ≥ S` or S in an island, upper bound
  CHART_PLUS → 20) and compared at every grid stack, for every island class of `9|bb|1`, `8|bb|1`, `2|bb|1` and
  `6|none|0` (push and all call rows): 0 mismatches. Sanity: HU BB ante 1bb at 10bb, SB push 75.6% / BB call 57.8%;
  `6|none|0` BB call vs SB at 10bb 37.6% (close to the published HU no-ante ≈ 37%).

The problems are in what the user is told about the range, not in its numbers.

## Findings

### P-1 (major) Non-BB "Defend" is a 3-bet/shove range but is named and saved as "defend"
The model gives flats only to the BB. For any other responder, "Defend" therefore means 3-bet + All-in, and at 15–25bb it
is almost all shove. Measured (8-max, BB ante 1bb, open 2bb):

| Spot | Option shown | Range | Save name |
|---|---|---|---|
| BTN vs CO 25bb | Defend (3-bet + All-in) | 20.4% (3-bet 0.5%, All-in 20.0%) | `BTN defend vs CO 25bb` |
| SB vs BTN 25bb | Defend (3-bet + All-in) | 29.6% (3-bet 0.0%, All-in 29.6%) | `SB defend vs BTN 25bb` |
| SB vs BTN 15bb | Defend (All-in) | 30.8% | `SB defend vs BTN 15bb` |

To an MTT player, "defend" means call + 3-bet. A saved "SB defend vs BTN 25bb" that is a 30% reshove range will be
misread later, outside the form, where the action label is not shown. Study explains the merge (note `pf-noflat`). The
Ranges form does not, and the disclosure only says "chi tiết ở Study → Preflop 15–60bb" as plain text, not a link,
although the spec says "the disclosure links to Study".

**Fix:**
- When `node.kind === 'vsRaise' && node.hero !== n − 1`, show an inline note: `Mô hình chỉ cho BB call (flat): với
  {hero}, Defend = 3-bet + All-in.`
- Name non-BB defends after what they contain: `BTN 3-bet/shove vs CO 25bb`, or `SB shove vs BTN open 15bb` when the
  only option is All-in.
- Also add "open" to the vsRaise single-action names: `BB call vs BTN open 25bb`, `BB shove vs BTN open 25bb`.
  Otherwise `BB call vs BTN 25bb` reads like a call of a shove.

### P-2 (major) SB "limp-or-raise" setting is silently ignored
The default GG preset has `open.sb = 'limpRaise'`, and so does Stars. Preflop Study shows `SB chỉ raise trong đợt này
(limp sẽ có sau).` (PreflopStudy.tsx:186); RangeImport shows nothing.

Measured: 8-max 25bb, the imported `SB open 25bb` is 59.3% combos (Raise 42.8% + All-in 16.4%). A GG player who limps
the SB will take this as their SB strategy. Also, the settings line reads `open 2bb`, but the SB opens to openBb + 1
(3bb) in the model, and the RFI caption never states the size.

**Fix:** In the preflop form, reuse the Study notice when `settings.open.sb === 'limpRaise' && n ≥ 3 && node.hero ===
n − 2` (or always, as Study does). When the hero is the SB, put the SB size in the RFI caption: `SB open 3bb (RFI) —
25bb — chipEV`.

### P-3 (major) Default stack is the hero's own stack, not the effective stack
`heroStackBb` returns `stacks[heroSeat − 1]`. The model is uniform-stack, so the stack that matters is the effective one
against the players behind.

Measured: `stacks = [60, 12, 15, 14, 18, 20, 16, 13]`, hero seat 1 gives preflop default 60bb and the Nash form's
"deep" note (`dùng "Nạp từ Preflop 15–60bb"`). At that table nobody covers more than 20bb. The right study spot is
roughly a 15–20bb game, the 60bb RFI range is far too loose for a shove-or-fold table, and the note steers the user
away from the Nash chart.

**Fix:** Default to `min(hero, max(other stacks))`: the largest stack the hero can actually play against. Alternatively
use min(hero, median of others), and say so in the stack note: `Stack hiệu dụng ≈ {X}bb (stack của bạn {Y}bb)`. Keep
`avgStackBb` when no per-seat stacks are given.

### P-4 (minor) Save names drop the table setup, so they collide
`importName` gives `BTN open 25bb` for 8-max BB ante 2bb, 6-max no ante 2.5bb, and so on. Saved ranges keep only the
name (the metadata is out of scope), so two different ranges look identical in the saved list. Nash names are similar
(`BTN shove 12bb (Nash)`).

**Fix:** Append a short setup tag within the 100 characters: `BTN open 25bb · 8-max BB ante · 2bb`,
`BTN shove 12bb (Nash · 9-max BB ante)`. The RFI "All-in" option name `BTN all-in 25bb` should use the glossary verb:
`BTN open shove 25bb`.

### P-5 (minor) Nash call caption drops "(người giữa đã fold)"
The glossary heading form is `{hero} call vs {opener} shove[ (người giữa đã fold)]`, and the Nash chart title uses it.
Measured: `nashCaption({n:9, ante:BB1}, call UTG → BB, 10bb)` gives `Nash chart 9-max · BB ante 1bb — BB call vs UTG
shove — 10bb — chipEV`, with no suffix although 7 players folded in between. This matters: the range assumes everyone
in between folded, which narrows the shover's value range.

**Fix:** In `nashCaption`, add ` (người giữa đã fold)` when `caller > opener + 1`, as NashChart.tsx:200 does.

### P-6 (minor) Non-monotone and ≈ indifferent Nash hands come in at 100% with no flag
Measured: 9-max UTG has A8s at value 11.5 with island [13, 13]. A8s is in at 13bb but out at 12.5 and 13.5. J9s is in
at 12.5–13 only; 33 at 11.5 only. Across all push rows of `8|bb|1`, 5–10 classes per stack are in only because of an
island (8bb: 6, 10bb: 10, 12bb: 6, 15bb: 5; for example UTG 98s at 10bb, UTG+1 QJo at 12bb). These blinking hands are
near-zero-EV boundary hands. The chart marks them `*` and hatches ≈ indifferent cells, but the import paints them as
pure 100% and says nothing.

**Fix:** Add a caption line: `Gần ngưỡng / không đơn điệu ở {S}bb: A8s, J9s… (chơi hay fold chênh rất ít)`. List the
classes that are in only through an island, plus `row.mixed` classes whose value equals S. Fractional weights stay out
of scope.

### P-7 (minor) The approximation disclosure omits the preflop model's main simplifications
`.ri-approx` says, for Preflop, only "chipEV, sau flop ước lượng". It leaves out three things:
- every player has the same stack;
- only the BB flats;
- the SB never limps.

All three change the imported ranges, as P-1 and P-2 show. The Nash half lists its assumptions, so the text is
uneven.

**Fix:** `Preflop 15–60bb là chipEV, mọi người cùng stack, chỉ BB được call, SB không limp, sau flop ước lượng (chi
tiết ở Study → Preflop 15–60bb)`. Make "Study → Preflop 15–60bb" a link button, as the spec intends. This keeps one
"xấp xỉ".

### P-8 (minor) A satellite at early/mid stage gets no ICM note
The note fires only for `stage ∉ {early, mid}` or bounty events. In satellites, ICM pressure is large well before
"Gần bubble": every seat pays the same, so the chip value curve is flat at the top. Satellites are exactly where chipEV
ranges mislead most.

**Fix:** Also fire for `eventType === 'satellite'`, with the same text.

### P-9 (minor, pre-existing, now centralised) "Gặp open shove" vs the FIX-3 glossary
FIX-3 acceptance item 6 says the Preflop spot name is "Gặp shove". `PF_NODE_LABELS` (now shared by Study and Ranges)
says `Gặp open shove`, which origin/main also used, so B-81 introduces nothing new. But the Ranges form now also shows
the variant, next to `Gặp shove (call / fold)` in the Nash form. If the glossary stands, fix it once in
`PF_NODE_LABELS` (and the Study hint at PreflopStudy.tsx:273). If "open shove" was a later decision, update the
glossary.

## Checked and fine
- Weight rounding: `round(Σ freq × 100) / 100` on 3-decimal frequencies. Grid quantisation is 0.5%, so 0.5% → 1% and
  0.4% → 0, as documented. The caption shows the grid's own % combos.
- Option sets are right in every case:
  - RFI: Open / Raise / All-in.
  - vsRaise: Call only for the BB, including HU, where the BB is seat 1; 3-bet only when it fits a third of the
    effective live stack (8-max 15bb BTN vs CO: `Defend (All-in)` only; 40bb: 3-bet present).
  - vsJam: Call only.
- Defaults:
  - BB hero gets vsRaise vs BTN and the call chart vs SB. UTG on the call chart becomes BB. Push hero BB becomes SB.
  - Stack: clamped to 15–60, snapped to the grid; Nash rounds to 0.5bb, clamped to 1–20.
  - The short (< 15bb) and deep (> 20bb) notes point to the right form.
  - Default GG settings (8-max, PKO, mid, 40bb): preflop BTN RFI 40bb, Nash BTN push 20bb with the deep note, and the
    PKO chipEV warning. That is sensible.
- Rare and narrow facing nodes get the opener-frequency note (only its first clause, as specified).
- The "≥ −0.01bb counts as played" convention matches the chart.

## Ideas
1. **Effective-stack and ICM import.** Once B-44/B-45 land, import the Study push/fold range at the actual per-seat
   stacks with ICM/PKO. This is what an MTT player at 10–20bb most wants in the editor.
2. **Show the 15–20bb overlap.** At 15 and 20bb both sources exist (Nash push/fold vs the preflop open/jam). Offer
   "So sánh với Nash chart" or note the difference (for example BTN 15bb: % open-shove in Nash vs % Raise+All-in in
   Preflop), so students see when min-raising beats shoving.
3. **Option to paint Nash ≈ indifferent cells at 50%.** It would show where the chart's boundary is soft (the spec keeps
   this out of scope for now).
4. **Range-vs-range from an import.** Import the opener's range at a facing node too: "Range của {opener} khi open"
   (`openerRanges`, already computed). Then the student can send both to Equity (hero call range vs opener jam range).
5. **Diff overlay.** After an import over a hand-painted range, show the difference (cells added or removed) instead of
   only replacing it. This is the natural "chấm điểm range tự vẽ" exercise.
