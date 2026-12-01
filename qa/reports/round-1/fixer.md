# Fixer report — round-1

All major findings are fixed, along with the minor ones that were in scope. I rejected no finding; the reports were accurate. Nothing is committed; all changes are in the working tree.

**Final commands:** `npx tsc -p .` passes (exit 0). `npm test` passes all 72 tests in 3 files, including all 5 tester tests in `tests/edge.test.ts` that failed before. `npm run build` passes.

## Status per finding

Duplicate findings share one row.

| Finding | Status | Files changed | Test added |
|---|---|---|---|
| R-1 / T-1 / P-1: suited/offsuit dash ranges | fixed. Case normalisation now applies per character: `toUpperCase().replace(/[SO]/g, lower)`. | `src/lib/hands.ts` | `tests/round1-fixes.test.ts` › R-1/T-1/P-1. The tester's `edge.test.ts` dash test now passes. |
| R-7 / T-2 / P-2: frequency validation | fixed. The parser rejects empty values, NaN/Infinity, values outside [0,1], `x:y:z`, and percentages outside 0..100%. It accepts `50%`, which means 0.5. A bare `50` is still rejected so it cannot be confused with 0.5. | `src/lib/hands.ts` | round1 › R-7/T-2/P-2. The 4 tester tests in `edge.test.ts` now pass. |
| P-3: syntax | partial. Spaces around `-` and `:` are allowed, and `;` is now a separator. Deferred: specific combos (`AhKh`), `random`, `[50]…[/50]`, `KQ+`. The range model is per class, so specific combos are not trivial. | `src/lib/hands.ts` | round1 › P-3 |
| R-2 / T-3: equity shown on the wrong row | fixed. Each result is mapped back to the row it came from, so empty rows stay blank. Fewer than 2 players now gives an error. The win/tie line labels each entry `P<n>`. | `src/components/EquityTab.tsx` | browser check in `qa/scripts/fixer-round1-ui.cjs` (UI only; no `src/lib` change) |
| T-4: stale equity values | fixed. Any change to inputs, the board, or adding/removing a player clears the result. A version counter drops any result computed for older inputs. | `src/components/EquityTab.tsx` | browser check |
| R-3: worker failure leaves the UI stuck | fixed. `worker.onerror` and `onmessageerror` now reject every pending request with a Vietnamese error. `SolverTab` uses try/catch/finally and shows the error. | `src/lib/compute.ts`, `src/components/SolverTab.tsx` | none. The worker cannot run in vitest, so I checked the code path and confirmed in the browser that a normal solve still works. |
| R-4 / T-5 / T-6: trainer keys | fixed. Keys with Ctrl/Meta/Alt and auto-repeat are ignored. `R`/`F` work in upper case. Shortcuts are skipped only for text inputs, textarea, select and contentEditable; checkboxes no longer block them. | `src/components/TrainerTab.tsx` | browser check (Shift+R; key after clicking a checkbox; Ctrl+F/Alt+R ignored) |
| R-5: stats lag one drill | fixed. Stats refresh after `saveDrill` resolves, and a request counter drops out-of-order responses. | `src/components/TrainerTab.tsx` | none (needs Supabase) |
| R-6: `saveDrill` errors swallowed, `getUser` on every answer | fixed. It now uses `getSession()`, which is local, checks the insert `error` and throws it, and returns whether it saved. The UI shows "Không lưu được kết quả: …". | `src/lib/db.ts`, `src/components/TrainerTab.tsx` | none. This path needs a Supabase client; a mock harness would be new infrastructure. |
| R-8: unhandled promise rejections | fixed. Errors are now caught for `deleteRange`, `signOut` (error shown next to the email), and `signInWithOtp`. | `src/components/RangesTab.tsx`, `src/components/Auth.tsx` | none |
| R-9: auth state race | fixed. Removed the `getUser()` call; the app relies only on `onAuthStateChange`, which emits INITIAL_SESSION first. | `src/components/Auth.tsx` | none |
| R-10: RLS performance and constraints | fixed. Policies use `(select auth.uid())`. Added an index on `ranges(user_id, created_at desc)`. Added CHECK constraints: `name` 1..100 characters, `data` is a 169-element array, `action` is raise or fold, `correct_freq` is in 0..1, and length limits on `position`/`hand`. The name input has `maxLength=100`. A note explains that existing tables need `alter table … add constraint … not valid`. | `supabase/schema.sql`, `src/components/RangesTab.tsx` | none (SQL) |
| P-4: matrix noise flips boundary hands | fixed. The app now ships a precomputed 169×169 matrix (`src/lib/equity-matrix.json`, 85 KB, bundled only in the worker). It has 200k stratified samples per class pair, so the standard error is at most 0.11pp. `qa/scripts/gen-equity-matrix.ts` generates it in about 5 minutes on 4 cores. The solver starts instantly because the matrix is no longer built at runtime. The diagonal is now exactly 0.5. All the flips the critic listed now match the accurate values: 5bb 65o push 0, 10bb 97o push 0.99 and Q8o call 0.01, 15bb Q3s/J4s 0, 85s 0.99, 22 call 1, 20bb Q4s 0, 98o/54s 0.99. | `src/lib/pushfold.ts` (`loadEquityMatrix`, `validComboPairs`, diagonal), `src/lib/worker.ts`, `src/lib/equity-matrix.json` (new), `tsconfig.json` (`resolveJsonModule`), `qa/scripts/gen-equity-matrix.ts` (new) | round1 › P-4 (matrix consistency; AA–KK ≈ 81.9%, AKs–QQ, 72o–AA, 22–AKo within published values; diagonal 0.5) |
| P-5: fake mixed strategies from fictitious play | fixed. The UI and the default now use 5000 iterations, about 1s in the worker. Only 1–4 cells per stack are fractional (10bb: Q6s call 0.22, 43s push 0.6). 10bb gives 58.3% shove and 37.3% call, matching published HU Nash. | `src/lib/pushfold.ts`, `src/components/SolverTab.tsx` | round1 › P-4/P-5: 10bb ≈ 58/37; no hand moves ≥0.5 between 5000 and 10000 iterations at 5/10/15bb; at most 6 fractional cells |
| P-6: stack slider and no-ante | fixed. The slider is capped at 1..20bb. Above 15bb a warning appears. The text says the model has no ante and is only reasonable up to 15bb. The EV label now also gives EV relative to folding immediately. Ante support is deferred (feature). | `src/components/SolverTab.tsx` | browser check |
| P-7: SB raise-or-fold and open size not stated | fixed. The trainer says "Raise = open 2.5bb", or "3bb (SB chơi raise-or-fold, không limp)" for SB. The Ranges tab and the `presets.ts` header state the same assumptions. | `src/components/TrainerTab.tsx`, `src/components/RangesTab.tsx`, `src/lib/presets.ts` | browser check |
| P-8: loose presets | fixed. HJ is 23.4% → 21.4%. CO is 31.1% → 28.0%. UTG 76s and 65s are now 0.5 (UTG 17.9%). Presets are still labelled approximate. | `src/lib/presets.ts` | round1 › P-8 (position order, HJ 19–23%, CO 25–29%, UTG 76s/65s = 0.5) |
| P-9: CO Q7s hole | fixed. CO Q7s is now 0.5, the same as Q6s. | `src/lib/presets.ts` | round1 › P-9 |
| P-10: trivial deals and binary scoring | fixed, kept simple. New `src/lib/trainer.ts`: <ul><li>`isNearBoundary` returns true for a mixed hand, or one whose 8 grid neighbours have a different frequency.</li><li>`dealCards` takes 50% of deals from near-boundary classes, weighted by combos.</li><li>`grade` returns one of four verdicts: correct, mixed, minor, or severe (the chosen action has frequency 0 and the hand is far from the boundary).</li></ul>The feedback keeps "✓ Đúng / ✗ Sai — …" and then adds "Spot mix…", "Lỗi nhẹ…" or **"Lỗi nặng…"**. The stats rule is unchanged (correct if the chosen action is played at least 25% of the time). | `src/lib/trainer.ts` (new), `src/components/TrainerTab.tsx` | round1 › P-10 (boundary detection, verdicts for AA fold, 72o raise, K7s, 76s; deal share ≈ 0.5 + 0.5·base ± 4pp) |
| P-11: terminology and UX | fixed. UTG now reads "Bạn mở đầu (first in) ở UTG". The open size is stated. Uppercase R/F work. "Stack hiệu dụng" is added. Equity shows 1 decimal and "sai số ±~0.2%". Deferred: dead-card input (feature). | `src/components/TrainerTab.tsx`, `src/components/SolverTab.tsx`, `src/components/EquityTab.tsx` | browser check |
| Ideas 1–6 (poker-critic) | deferred (feature ideas, out of scope) | — | — |
| Tester observation: `tests/` is not typechecked | deferred (not a finding; needs a separate tsconfig for tests) | — | — |

## Browser verification

`qa/scripts/fixer-round1-ui.cjs` (new) passes all 13 checks on 4 consecutive runs against `vite preview`, with no page or console errors. It covers T-1, T-2, T-3, T-4, T-5, T-6, R-4, P-6, P-7, P-11, and a 10bb solve (58.3% / 37.3%, about 1.3s).

The tester's `qa/scripts/smoke.cjs` passes 59 of 63 checks. The 4 failures come from intentional behaviour changes, so the tester should update those expectations next round:
- `ranges: invalid input "A2s+;" shows error`: `;` is now a separator (P-3).
- `equity: full 5-card board (KK 100%)`: the script expects `100.00%`, but equity now shows 1 decimal (P-11).
- `solver: 25bb solves` and `solver: 30bb (max) solves`: the slider is now capped at 20bb (P-6).

I restored `qa/scripts/smoke-results.json` to the tester's baseline after running the script.

## Notes for the next round

- Delete `src/lib/equity-matrix.json` and run `npx vite-node qa/scripts/gen-equity-matrix.ts` to regenerate it. Pass a sample count, e.g. `-- 20000`, for a faster run.
- `buildEquityMatrix` is kept for the existing tests. It now skips sampling the diagonal, so seeded matrices differ slightly from before; the tests do not depend on exact values.
- New files are not yet listed in the CLAUDE.md layout: `src/lib/trainer.ts` and `src/lib/equity-matrix.json`. I did not edit CLAUDE.md.
