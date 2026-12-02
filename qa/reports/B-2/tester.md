# QA round B-2 — tester report (ICM tab, `src/lib/icm.ts`)

Worktree `/home/user/wt-B-2`, branch `feat/B-2-icm` (HEAD `1fc3945`). Preview on port 4173 (stopped afterwards). Nothing under `src/` was changed and nothing was committed.

## Summary

| Check | Result |
|---|---|
| `npx tsc -p .` | pass |
| `npm test` (before new tests) | pass, 207/207 |
| `npm test` (with new `tests/b2-icm-edge.test.ts`) | 224/227. The 3 failures are real bugs T-1 and T-2, left failing on purpose |
| `npm run build` | pass (`icm-*.js` 5.4 kB and `IcmTab-*.js` 9.8 kB are separate chunks) |
| Regression smoke `qa/scripts/smoke.cjs` (Trainer, Ranges, Equity, Solver, ICM) | pass, 75/75, no console or page errors |
| ICM browser probes `qa/scripts/b2-tester.cjs` | 68/70. One failure was a mistake in my own check (see the notes); the other is T-4 |
| ICM: prefill from settings (GG PKO default, Stars freezeout, satellite, satellite bubble, SNG, SNG final table, WPT KO, Live final table, 10k bubble, 100k ITM, 2-max) | pass. All compute in about 0.4–0.7 s, with no errors |
| ICM: stacks, bounties and hero seat from the settings drawer | pass |
| ICM: adding seats up to 10 (the "+ Ghế" button disappears at 10) and removing down to 2 (the × buttons disappear) | pass |
| ICM: the hero radio follows when seats are removed | pass |
| ICM: errors for 0, negative, empty or `e` stacks, players left < seats, players left > 100000, non-integer or empty players left, field average 0 or −5, 1bb = 0 chips, bounty 0 | pass. Each shows a Vietnamese error and hides the matrix |
| ICM: overflowing or denormal stacks (1e308, 1e-320) | **fail (T-1, T-2)** |
| ICM: switching between bb and chips keeps $EV; changing the 1bb value keeps $EV | pass |
| ICM: Σ table $EV + field $EV = paid pool (exact engine) | pass |
| ICM: labels "tính chính xác" (no field), "tính đủ … (sân gộp theo stack TB)" (with a field), matrix "(xấp xỉ)" (10k bubble, 100k ITM) | pass |
| Heatmap: N×N, empty diagonal, equal stacks give equal BF, tooltip shows BF, required equity and risk premium | pass |
| Fast successive edits: the result shown matches the last input (no stale answer) | pass |
| Worker error: icm chunk blocked → `Failed to fetch dynamically imported module` shown, not stuck on "Đang tính…"; the next edit after unblocking recovers | pass |
| Keyboard: arrow keys on the hero radio, Tab order, Enter on "+ Ghế" and "Xoá ghế", ArrowUp on number inputs | pass. Focus is lost after deleting a seat (T-3) |
| Mobile 390px: no horizontal page overflow on any tab; ICM table and matrix scroll inside their own panel; editing works | pass |
| Mobile 390px: tap targets | **fail (T-4)** |
| Solver at 2 / 10 / 20bb (25bb is clamped to the 20bb maximum): ranges widen as the stack shrinks | pass (smoke: push 40.2 < 58.3 < 89.6, call 21.7 < 37.3 < 100) |
| Console and page errors (desktop + mobile) | none |

## Failures

### T-1 (minor) Stacks whose sum overflows the largest float give $EV 0 for everyone
- Steps: ICM tab, default settings. Set "Số người còn lại" = 8. Set Stack ghế 1 = `1e308` and Stack ghế 2 = `1e308`.
- Expected: either a validation error, or $EV that still adds up to the paid pool (seats 1 and 2 split the top places).
- Actual: no error. Every row shows `0.00% | 0.000% | 0.00`, and every off-diagonal matrix cell shows `—`. Library: `icmEquity([1e308, 1e308], [0.6, 0.4])` returns `[0, 0]`, and `icmReport(...).chipShare` is `[0, 0]`.
- Suspected cause: `src/lib/icm.ts:66` only checks that each stack is finite. The chip sum then overflows to `Infinity` in `dpEquity` (`src/lib/icm.ts:143`, `total = chips[...] + fieldChips`) and in `icmReport` (`src/lib/icm.ts:384`). Possible fixes: also reject inputs whose sum is not finite, or rescale the stacks (for example divide by the largest stack) before running the DP.
- Tests: `tests/b2-icm-edge.test.ts` › "two stacks of 1e308 …" and "report on overflowing stacks …".

### T-2 (minor) A denormal stack (about 1e-320) shows "Infinity%" $EV
- Steps: ICM tab. Remove seats down to 2. Set "Số người còn lại" = 10 and "Stack TB ngoài bàn" = 25. Set Stack ghế 1 = `1e-320` and Stack ghế 2 = `10`.
- Expected: $EV close to 0 for seat 1, and no Infinity or NaN.
- Actual: the $EV column for seat 1 shows `Infinity%` and every bubble factor shows `—`. Library: `icm([1e-320, 10], ggPayouts, {count: 8, stack: 25}).equity[0] === Infinity`. Without a field, `icmEquity([1e-320, 10], [0.6, 0.4])` returns `[NaN, 0.6]`.
- Suspected cause: `src/lib/icm.ts:150` computes `inv = p / total`. When only the denormal player is left, `total` is about 1e-320, so `p / total` overflows to Infinity. Line 155 then computes `q = stacks[i] * inv`, which is Infinity × tiny = Infinity, or NaN once `p` has underflowed. Computing `q = (stacks[i] / total) * p` avoids the overflow. Rejecting stacks below a sane minimum in `icmInputErrors` would also work.
- Test: `tests/b2-icm-edge.test.ts` › "a denormal stack (1e-320) …".
- Both T-1 and T-2 need absurd inputs, so the severity is minor. The number inputs do accept them without complaint, though.

### T-3 (minor, a11y) Focus is lost after deleting a seat with the keyboard
- Steps: Tab to "Xoá ghế 3" and press Enter.
- Expected: focus moves to a nearby control (the next row's × button, or "+ Ghế").
- Actual: the row is removed and `document.activeElement` is `BODY`, so a keyboard user restarts from the top of the page.
- Suspected location: `src/components/IcmTab.tsx:113` (`removeSeat`) and the button at line 189. The focused button unmounts and nothing receives focus.

### T-4 (minor, mobile) ICM tap targets are smaller than 24px
- Steps: open the page at a 390×844 viewport (mobile, touch), go to the ICM tab, and measure the controls.
- Actual: the hero radios ("Ghế N là bạn") measure 13×13 px, and the × buttons ("Xoá ghế N") measure 17×20 px (16 controls in total). This is below WCAG 2.2 AA target size (24×24) and hard to hit with a finger.
- Suspected location: `src/components/IcmTab.tsx:176` (radio) and `:189` (`button.link.danger`). No CSS sizes them in `src/styles.css:59-69`.

## Notes and observations (not bugs)
- My check "stack 1e308: $EV sums to the paid pool" failed only because my script compared against 100% while 10 players were left out of 150 paid places. With a single 1e308 stack plus a field the result is correct: 100% of chips and 15.5% $EV, which is 1st place. The real overflow needs two or more huge stacks (T-1).
- The Σ $EV totals shown in the scenario table for 10k bubble (100.567%) and 100k ITM (90.000%) are not bugs. 100.567% comes from summing the field row's 3-decimal rounded value × 1,493 players. 90% for 100k ITM is Σ payouts of the remaining places. Unit tests confirm the merged engine conserves the pool exactly.
- The ICM table is reset when you leave the tab: change stack 1 to 66, switch to Trainer and back, and it shows the prefill again. Saving an unrelated setting (open size) keeps the edits. Saving stacks, bounties or hero from the drawer prefills again, as intended. This is possibly a UX issue for the ux-critic, not a defect.
- Changing chips → bb with an empty "1bb =" field silently converts at 1000 chips/bb (`IcmTab.tsx` `setUnit`). This works as coded and may deserve a hint.

## New tests
`tests/b2-icm-edge.test.ts` (20 tests; 17 pass, 3 fail because of T-1 and T-2):
- Extreme magnitudes: overflow to Infinity (T-1, 2 tests), denormal stack (T-2), stacks in the billions are scale invariant.
- Validation corners: Infinity stack, empty stacks or payouts, a field of 0 players ignores a NaN stack, negative field count, trailing zero payouts, partial payout tables (< 100%).
- Table + field: the pool is conserved for field sizes 1..991 (exact engine) and with the merged engine; table players with the field-average stack get exactly the field player's equity; moving chips from the field to a player raises that player's equity; report chip shares sum to 1; more than 18 table players with a field is rejected.
- Satellites and bubble factors: everyone paid an equal seat gives equity 1/3 and every BF NaN; the satellite bubble preset gives BF ≥ 1; BF of a big stack vs a short stack uses the effective stack; the matrix equals pairwise `bubbleFactor` with a field; the 100k ITM preset report finishes in under 5 s with the merged matrix.

## Scripts (`qa/scripts/`)
- `b2-tester.cjs`: ICM browser probes (prefill presets, inputs, seats, units, heatmap, keyboard, worker chunk failure, mobile 390px). Screenshots go to `$SHOTS` (default `/tmp`).
- `b2-repro.cjs`: focused UI repros for T-1 and T-2 and the re-prefill behaviour.
- `b2-icm-probe.mts`, `b2-denormal.mts`: numeric probes of `icm.ts` (`npx tsx …`).
