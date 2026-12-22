# B-44a fixer report

Worktree `/home/user/gto-trainer`, branch `claude/project-thread-plq5ll`. Nothing was committed. Reports read: poker-critic, reviewer, tester, performance-engineer and ux-critic.

## Findings

| ID | Severity | Status | Files changed | Test |
|---|---|---|---|---|
| P-1 | critical | **fixed** | `src/lib/preflop.ts`: `calledPot(…, stackOff = true)`. SRPs pass `false` (φ = 0) in `terminalStacks('srp')` and in the SRP share table `wS`. 3-bet and 4-bet pots keep the mixture. `src/lib/preflopGridBuild.ts`: new §5.4 bands below 20bb (BB vs BTN in [55, 80]%, vs UTG ≥ 35%, HU BB vs the min-raise ≥ 70%). A short-stack SRP probe was added to `preflopFingerprint`: no earlier probe reached an SRP below SPR 3, so the fix had left the gridId unchanged. Grid regenerated. | `tests/b44a-fix.test.ts` (φ_SRP = 0; the srp terminal does not depend on commitSpr; BB defence at 15 / 18bb vs BTN in [55, 80] and vs UTG ≥ 35; HU 12 / 15bb ≥ 70) |
| P-2 | major | **fixed** (same root cause) | `src/lib/preflopGridBuild.ts` `gridDashboard` returns `blocking` (the SB opener's jam-share trend). `scripts/build-preflop.ts` counts it as a failure. | `tests/b44a-fix.test.ts` (SB jam share 25bb ≤ 20bb + 1 pt). The build reports trend checks 3159 / 3159. |
| P-3 | major | **fixed** | `src/lib/preflopStudy.ts` `noFlatLaterText`. `PreflopStudy.tsx` shows `.pf-noflat-later` on every node after a raise whose 3-bettor is not the BB, and adds one sentence to the "Vì sao xấp xỉ?" flats bullet. Defaulting the villain to the BB is **deferred**: it was optional and would change the default spot. | `tests/b44a-fix.test.ts`; smoke (`.pf-noflat-later` on UTG vs BTN 3-bet) |
| P-4 | minor | doc part **fixed**, EV-tie badge **deferred** | `docs/PREFLOP.md` §9.2 now says "vs a BTN 3-bet" and gives the vs-BB numbers (3.4 / 7.5%). | — |
| P-5 | minor | **fixed** (with T-1, T-2, R-4) | see T-1 | see T-1 |
| P-6 | minor | **deferred** (as instructed) | — | — |
| R-1 | major | **fixed** | `src/lib/preflop.ts` `publishBestResponses`: the vs 3-bet fill values the 4-bet with the best continuation at vs 5-bet. It uses `max(cf5) − Σ t5·cf5`, computed before the vs-5-bet fill, which is the same formula as `exploitability`. `src/lib/preflopGrid.ts` `decodeOpener`: unstored rows decode as pure fold, never all-zero. | `tests/b44a-fix.test.ts`: every masked vs 3-bet row equals the argmax of its EVs on all 40 / 50 / 60bb grid files and on live 6- and 9-max 60bb solves; decoded unstored rows are pure fold. `tests/p3-grid.test.ts` AC 4 was updated to the new decode (masked rows = 200 fold units, every row sums to 200). The reviewer's repro now reports 0 of 111,848 rows wrong (was 422). |
| R-2 | minor | comment **fixed** (as instructed) | `src/lib/preflop.ts`: the `PREFLOP_REACH_EPS` comment now says the vs-5-bet own reach is a product of two rounded frequencies. | — |
| R-3 | minor | **fixed** | `src/lib/preflopStudy.ts`: `PF_NARROW_LATER = 0.01`. `narrow` is now set on later nodes with that threshold. The narrow note names the villain (`villainOf`) instead of the opener. | `tests/b44a-fix.test.ts` |
| R-4 | minor | **fixed** | see T-1 | see T-1 |
| R-5 | minor | **deferred** (as instructed) | — | — |
| T-1 | minor | **fixed** | `missingNodeText` now takes `{ kind, stackBb, hero, villain, threeBet }` and returns `{ text, target, targetLabel }`. It always targets a node that exists for the same hero and villain: (1) the villain without a small 3-bet → "Gặp 3-bet shove"; (2) the opener without a 4-bet to size → the All-in column of "Gặp 3-bet"; (3) the 3-bettor hero without a small 3-bet → "bạn (X)…" and the All-in column of "Gặp open raise"; (4) the opener has no 4-bet to size vs the hero → "Gặp 4-bet shove". | `tests/b44a-fix.test.ts`: 8-max 15 / 25 / 40bb, every opener, responder and missing kind; the target node exists and the text names the right player. `tests/b44-study.test.ts` updated. |
| T-2 | minor | **fixed** | as T-1 (`PreflopStudy.tsx` now passes the hero and `villainOf(node)`) | `qa/scripts/b44a-tester-edge.test.ts`: the pinned text was updated to the new wording |
| T-3 | info | no change | (40bb small 4-bet is available but almost never used: a model result, already described as "available from" in the copy) | — |
| U-1 / U-2 | high | **fixed** | `PreflopStudy.tsx` + `preflop.css`: `.pf-away` cells are hatched, have no action bars and show a muted readable label. `st-dim` is now used only by the filter (opacity .35, and the selected cell stays at full strength). Legend entry "Không đến được" with a hatched swatch. | smoke: `.pf-away` count > 0, no bars, legend entry |
| U-3 | high | **fixed** | The `.pf-missing` notice is rendered inside `.pfs-spot`, right under the node radio row, with a button `Xem “<node>”` that switches the node. | smoke: clicking the button switches to "Gặp 4-bet shove" |
| U-5 | medium | **fixed** | `preflop.css`: `@media (pointer: coarse)` sets 40px node labels. | — |
| U-6 | medium | **fixed** | `summaryText` states the base ("UTG đến đây với 19.1% số tay (open raise). Trong các tay đó: …"), hides parts that round to 0.0%, uses "Defend X =" only for ≥ 2 non-fold parts, and says "không có tay hỗn hợp" when nothing is mixed. | `tests/b44a-fix.test.ts` (exact strings), `tests/b44-study.test.ts`, smoke |
| U-7 | medium | **fixed** | Villain selects are labelled (aria and visible) by role: "Người 3-bet", "Người 3-bet shove", "Người 5-bet shove", "Người 4-bet", "Người 4-bet shove"; "Người open" on the first nodes. | smoke uses "Người 4-bet" / "Người 4-bet shove" |
| U-8 | medium | **fixed** | Detail panel: the unreached note is above the table (`.st-rare`), the star reads "★ tốt nhất (giả định)", and the equity line reads "— equity all-in (đã tính card removal, chưa tính hiện thực hoá)". The realization caveat is dropped on all-in nodes. | smoke (the AA detail still matches "Equity vs range open") |
| U-12 | low | **fixed** | `.pf-nodes label:has(input:checked)` is brand-coloured and semibold | — |
| U-4, U-9, U-10, U-11 | medium / low | **deferred** (as instructed) | — | — |
| F-1 | high | **fixed** (re-base) | `bench/budgets.json`: 4 preflop chunks re-based at 1.15× of the sizes measured after the fixes. preflopService 32.1 / 13.1, preflopStudy 13.2 / 5.8, PreflopStudy.js 18.4 / 7.1, PreflopStudy.css 2.6 / 1.06 (KB raw / gz). Written reason in `_doc_b44a_fix`. | — |
| F-2 | medium | **deferred** (B-44b) | The bit-identical fold of the two 4-bet sums is not trivial in `sums` (it needs a new 4-vector pass and a golden re-proof), so it was not applied. Deeper speedups and the ICM warm start belong to B-44b. | — |
| F-3 | medium | (a) **fixed**; (b) / (c) **deferred** | `src/lib/preflopStudy.ts` `equityVs`: an empty villain range returns a NaN row with no 169² pass (same output). Transferables and lazy kinds are deferred. | `tests/b44a-fix.test.ts` (NaN rows exactly where the range is empty) |
| F-4 | low–med | no change | The grid is 11.8 / 12 KB max gz and 964.5 KB gz total after the regeneration (was 11.79 / 967). | — |
| F-5 | — | already fixed by perf | — | — |
| F-6 | medium | **deferred** (main's CSS font, separate task) | — | — |
| F-7 | info | no change | — | — |

## Measured after the fix (8-max, BB ante 1bb, open 2bb; BB defence = call + 3-bet + jam)

| Spot | before (shipped f90042fad8) | after (shipped 7c5365a791 / live) |
|---|---|---|
| BB vs UTG, 15bb | 17.7% | 51.9% (grid) |
| BB vs BTN, 15bb | 41.1% | 69.4% (grid) |
| BB vs UTG / BTN, 18bb | — / 49% | 41% / 68% (live) |
| HU BB vs the min-raise, 12 / 15bb | 65 / 68% | 84 / 80% (live) |
| SB jam share of RFI, 15 / 18 / 20 / 22 / 25 / 30bb | 49 / 26 / 20 / 20 / 28 / 10% | 82 / 59 / 46 / 35 / 28 / 10% (monotone; same as commitSpr 0, as expected for an SRP-only change) |
| UTG vs BTN 3-bet, 60bb | 4-bet 23.1%, jam 2.8% | 4-bet 23.1%, jam 2.8%; BTN folds 50.5% to the 4-bet (unchanged) |

## Grid regeneration
- Built with `npm run build:preflop -- --jobs 4`: 945 sub-games in 281 s, written to `public/preflop/7c5365a791/`.
  - gridId: 1ac20cba4f → 687272a619.
  - The script deleted the old `f90042fad8` directory.
  - It rewrote `src/lib/preflopGridId.ts`.
- Sizes: max file 11.8 KB gz, 964.5 KB gz total, 3,892.9 KB raw.
- Quality: worst decoded exploitability 0.000982 bb, trend checks 3159 / 3159, all §5.4 bands pass (the new short-stack bands included).
- `qa/scripts/b44a-reviewer-grid-br.test.ts` read the hard-coded old grid id. It now reads `PREFLOP_GRID_ID`.

## Docs
`docs/PREFLOP.md`:
- §9.2: the stack-off mixture is now limited to 3-bet / 4-bet pots. The false "SRPs at ≥ 20bb unchanged" and "< 1.5 points" claims are replaced by a table of measured numbers. The vs-BTN / vs-BB 4-bet numbers are added (P-4).
- §9.3: the new copy, villain labels, missing-node targets, the no-flat-later notice and the narrow-later threshold.
- §9.4: the new grid, P-2 explained as the SRP bug, the trend check blocking again, the fingerprint probe and R-1.

## Final command results
- `npx tsc -p .`: pass
- `npm run typecheck:tests`: pass
- `npm test`: pass (97 files, 1564 tests, including the `qa/scripts/b44a-*.test.ts` files)
- `npm run build`: pass
- `node qa/scripts/smoke.cjs` against `npx vite preview --port 4173`: **160/160 passed** (3 new B-44a checks; the summary regex and the "Người 4-bet" label were updated)
