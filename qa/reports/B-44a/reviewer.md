# B-44a reviewer report

Scope: `git diff origin/main...HEAD -- ':!public/preflop'` on branch `claude/project-thread-plq5ll` (PR 51). Covers the 4-bet / 5-bet branches and the stack-off model in `src/lib/preflop.ts`, grid format 3 in `src/lib/preflopGrid.ts`, and the Study logic and UI in `preflopStudy.ts`, `preflopService.ts` and `PreflopStudy.tsx`.

**What I checked and found correct:**
- **Counterfactual values:**
  - `cf3[T_4BET]` and `cf5`: the fold remainder, the 4-bet-pot table `w4` and the 5-bet showdown are right.
  - The responder sums `K4/S4/K5/B5/T5`, `F3` minus `K4`, the `c4R` values, and the `cr[R_3BET]` term that sums over `vs4R`.
- **Scaling:** `cf5` is scaled by the opener's reach exactly like `cf3`, so the best-response formula `cf3[T_4BET] − v5 + max(cf5)` is consistent.
- **Best responses in exploitability:**
  - Opener: the 4-bet followed by the best response at vs-5-bet.
  - Responder: `vs4` and `vs4R` are disjoint subtrees after the 3-bet, and both get their correction.
- **Averaging:** `vs5` is weighted by `raise × 4-bet` using σ_t (accumulated before `regretMatch`), and `vs4R` by the 3-bet.
- **Stack-off model:** the `calledPot` algebra (σ, invEff and potEff against the tables) and the dead money match `terminalStacks`.
- **Grid format 3:**
  - The writer and the reader use the same layout (`u3[2]` is the 4-bet slot).
  - The format bump makes old files fail decoding, so the app falls back to an on-demand solve.
  - `remapOpenerResult` and `remapEntry` are now generic over the node kinds.
- **Tests and typecheck:** `npx tsc -p .` passes, and so do `tests/b44-*.test.ts` (14 tests).
- **Performance is acceptable:**
  - Live solves at 60bb with the 4-bet are 1.4–1.8× slower: 6-max UTG 992 → 1404 ms (410 → 470 iterations); 9-max UTG 1102 → 1939 ms. At 40bb there is no 4-bet and no change.
  - All solves converged.
  - `preflopEquities`, now covering 7 node kinds, takes about 10 ms for 9-max at 60bb.

Repro scripts are in `qa/scripts/b44a-reviewer-*.test.ts`. Run them with `npx vitest run <file> --dir qa/scripts`.

---

## R-1: Grid "best response" rows at vs 3-bet are not the best response; 4-bets are missed for classes the opener never raises
- **Severity:** major (wrong strategy shown with a "this is the best response" note; the shipped grid and a live solve disagree). **CONFIRMED.**
- **Where:**
  - `src/lib/preflop.ts:1121-1126`: `publishBestResponses` fills vs-5-bet rows, then vs-3-bet rows.
  - `src/lib/preflop.ts:526-528`: the order `evaluate` → `publishBestResponses(unreached)` in `evaluatePreflopProfile`.
  - `src/lib/preflopGrid.ts:227-236`: `decodeOpener` leaves rows that are not stored as all-zero.
- **What's wrong:**
  - `fill()` picks the argmax of `s.cfv` from the last `evaluate('avg')`. The "Deepest first" comment suggests the vs-5-bet fill feeds into the vs-3-bet fill, but it does not, because `cf3[T_4BET]` is not recomputed in between.
  - On the grid path, the vs-5-bet rows that are not stored (every class the opener never raises or never 4-bets) are decoded as all-zero rows, not as a distribution.
  - The first evaluation therefore computes `cf3[T_4BET] = fold part + call part + 0·cf5`. That counts a 5-bet jam as the opener ending with 0 chips, so the 4-bet's value is far too low.
  - The vs-3-bet fill then almost never picks the 4-bet for those classes.
  - The second `evaluate('avg')` computes the correct EVs of the row it published.
- **Failure scenario (shipped grid `pf-bb1-ring-o2-s50.json`, UTG vs UTG+1 3-bet, class 33):**
  - The published row is "Call 100%" (EV 48.303bb), but Raise (4-bet) is worth 48.353bb.
  - The Study dims the cell and its detail says "dòng trên là phản ứng tốt nhất nếu có". Its own `best` index (computed from the EVs) points at 4-bet while the frequency bar shows Call 100%.
  - Over all 81 shipped 40/50/60bb files: 422 of the 111,848 rows that are not stored are not the best response, e.g. "UTG+1 vs BTN 33: published fold 38.000, best raise 38.101".
  - Repro: `qa/scripts/b44a-reviewer-grid-br.test.ts`.
  - Live solves are not affected in practice: the same check on 6 live solves (`qa/scripts/b44a-reviewer-stale-br.test.ts`) found 0 mismatches, because there the stale vs-5-bet rows are real distributions.
- **Impact limits:**
  - Exploitability and reached EVs are unaffected (those rows have 0 own reach).
  - The open-raise EVs shown are correct: `publish()` re-fills from fresh cfvs.
  - Only the dimmed rows of "Gặp 3-bet" on grid stacks are wrong.
- **Fix (any of these):**
  - (a) In `fill` for `views.vs3bet[j]` when a 4-bet exists, use the value with the best continuation, exactly as in `exploitability`: `cf3[T_4BET][h] − Σ_a t5[a][h]·cf5[a][h] + max(cf5[C_FOLD][h], cf5[C_CALL][h])`. Do this after the vs-5-bet fill, or simply with the max.
  - (b) Run `evaluate('avg', 'opener')` between the vs-5-bet fill and the vs-3-bet fill.
  - (c) Make `decodeOpener` give rows that are not stored a valid distribution (e.g. pure fold), so the first pass is never fed zero rows.
  - Do (a) or (b) plus (c). Add a regression test: decode a grid opener, and check that every masked vs-3-bet row equals the argmax of `ev`.
  - The grid needs no rebuild, because rows that are not stored are filled at load time. Only the loader output changes.

## R-2: Reach threshold of vs-5-bet rows is applied to a product of two rounded frequencies
- **Severity:** minor. **PLAUSIBLE** (by reasoning; not measured).
- **Where:**
  - `src/lib/preflopGrid.ts:169`: vs-5-bet rows are stored where the rounded `raise > 0` and `4-bet > 0`.
  - `src/lib/preflop.ts:1122-1123`: own reach = `raise × vs3[T_4BET]` against `PREFLOP_REACH_EPS`.
- **What's wrong:**
  - The `PREFLOP_REACH_EPS` comment (preflop.ts:550-553) argues that the grid and a live solve publish the same rows because one rounding step (1/200) equals eps.
  - That holds for a single rounded frequency. It does not hold for `raise × 4-bet`, which is a product of two rounded values.
- **Example:**
  - The solver has raise 0.1024 × 4-bet 0.0494 = 0.00506 ≥ eps, so it publishes the own-reach average.
  - Rounding gives 0.100 × 0.050 = 0.00500. This is still kept, but values just below that refill differently. Example: solver raise 0.103 × 4-bet 0.0485 = 0.0050 kept; rounded 0.105 × 0.045 = 0.0047 < eps.
  - In that case the loader replaces the stored average with a pure best response, so grid and live rows differ on a few low-reach vs-5-bet rows.
- **Fix:**
  - Either compare against the rounded product in the solver's fill (round both factors to 1/200 first).
  - Or in the builder, store the vs-5-bet rows of classes whose rounded product is below eps as their best response, so the loader's refill is a no-op.
  - Or just correct the comment.

## R-3: No "range rất hẹp" note on the new nodes, whose villain ranges are almost always tiny
- **Severity:** minor. **PLAUSIBLE.**
- **Where:** `src/lib/preflopStudy.ts:349`. `narrow` is limited to `vsRaise` / `vsJam`.
- **What's wrong:**
  - The P-5 note exists because EVs move by up to ±0.4bb between two valid solves when the opposing range is below 3% (`PF_NARROW_RANGE`).
  - On the batch 2 nodes, `openerFreq` (the villain's share) is typically 0.5–3%: 4-bet ranges, 5-bet jams, a 3-bet times its jam.
  - So these EVs are at least as unstable, but the note is suppressed. Users will compare grid and fresh EVs on "Gặp 5-bet shove" and see them jump with no warning.
- **Fix:** show a note specific to the node. Firing the P-5 wording almost always would be noise, so use the share of the villain's range at the node or the hero's `reachFreq`, with a lower threshold for later nodes.

## R-4: `missingNodeText` points a 3-bettor hero to the opener's node
- **Severity:** minor (UX wording). **CONFIRMED** by reading the code.
- **Where:** `src/lib/preflopStudy.ts:404-408` and `PreflopStudy.tsx:107`. `villain` is `positionLabels(n)[responderOf(node)]`, which for `vs4betJam` is the hero.
- **What's wrong:** for `vs4betJam` with no small 3-bet (e.g. 20bb), the text says "BB không có 3-bet nhỏ … xem 'Gặp 3-bet shove'".
  - "Gặp 3-bet shove" is a node where the hero is the opener, so it is not the hero's own spot.
  - The hero's all-in is shown under "Gặp open raise".
- **Fix:** branch on `isOpenerHero(kind)`. For hero-is-responder kinds, say "bạn chỉ có all-in ở Gặp open raise".

## R-5 (maintainability, low): Infosets for the new branches are allocated and updated on branches that have no 4-bet
- **Severity:** minor. **CONFIRMED** by reading the code.
- **Where:** `src/lib/preflop.ts`: `vs4R` and `vs5` are created for every branch and included in `openerSets` / `responderSets`.
- **What's wrong:**
  - `updateRegrets` / `regretMatch` run on infosets whose cfvs stay 0 when `fourBet === null`.
  - The cost is negligible (2·nc·169 per half-iteration). The real problem is that it hides which infosets are live.
  - Unlike `vs3`, the `avail` mask does not encode "absent". An infoset that is absent looks like a uniform 3-action or 2-action strategy in `s.avg`, which is what `evaluatePreflopProfile` copies from `cur`.
- **Fix:** optional. Build `openerSets` / `responderSets` from the branches that have the node, or create the infoset with all `avail` false.

---

Nothing found in the React component beyond R-4:
- The `report` memo deps are complete, and stale results show the old node.
- `keepVillain` / `keepOpener` are coherent.
- The villain `<select>` is limited to seats after the hero.
- `missing` is computed only for fresh results.

`preflopService.remapEntry` is correct for the new equity kinds; the cache is in memory only, so there is no stale persisted shape.
