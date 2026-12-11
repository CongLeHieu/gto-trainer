# FIX-3 (B-71 copy pass): fixer report

Branch `fix/copy-pass`, worktree /home/user/wt-fix-copy-pass. Inputs: `poker-critic.md`, `reviewer.md`, `perf.md`
(perf has no actionable finding for this round). Duplicates merged: P-2 = R-1, P-5 = R-4.

| Finding | Status | Files changed | Test / check added |
|---|---|---|---|
| P-1 (major) Preflop approximation not on the first screen | fixed (option a: `details.pfs-why` moved above `<Results>`, so "xấp xỉ" still occurs exactly once per view) | src/components/PreflopStudy.tsx, docs/PREFLOP.md | fix3-tester: "xấp xỉ" inside the first 1280×800 viewport on Preflop (exactly one leaf element); the AC 8 "exactly once" count is unchanged and still passes |
| P-2 / R-1 session report fallback "Call vs shove" | fixed (`'Gặp shove'`) | src/lib/drillReport.ts | tests/fix3.test.ts: `situationText` of a spot without `stacks` returns "Gặp shove" (well-formed and open cases also covered). The banned scan now also covers `src/lib/*.ts`, matching quoted string literals only ('Call vs shove', 'Facing shove', 'Gặp open all-in', 'tất tay'; 'Solve' left out), plus a scanner self-check. Both new tests fail on the pre-fix code |
| P-3 Preflop "Gặp shove" → "Gặp open shove" | fixed (radio and rare-node hint) | src/components/PreflopStudy.tsx; selectors in qa/scripts/smoke.cjs, fix3-tester.cjs, p3-tester.cjs, p3a-tester-stacks.cjs, p3a-tester-explore.cjs, fix1-tester.cjs, fix1-tester-explore.cjs, fix3-poker-critic.cjs (all now `exact: true`) | fix3-tester: Preflop radios include "Gặp open shove" and no longer "Gặp shove" |
| P-4 "Giải" homonym | skipped (as instructed: keep "Giải") | none | none |
| P-5 / R-4 Nash chart opener buttons "Call vs X" | fixed (buttons show the position only; group aria-label "Người shove") | src/components/NashChart.tsx; qa/scripts/smoke.cjs, b4-tester.cjs, b4-verify-final.cjs | fix3-tester: call-chart openers are bare positions in group "Người shove", no "Call vs vị trí" group; b4-tester now expects "UTG … SB" |
| P-6 "Bàn của tôi" caveat | fixed: "(mô hình push/fold, kém chính xác khi > 20bb)" | src/components/DrillTable.tsx | none (copy only) |
| R-2 AC 4 check too weak | fixed. On a solved spot the check now expects 0 "Giải" buttons. It then solves 57bb off-grid, clicks "Huỷ" and asserts exactly 1 exact-name "Giải" button and no status | qa/scripts/fix3-tester.cjs | itself |
| R-3 "all-in / fold" next to "shove / fold" | deferred (optional, glossary allows it; B-66) | none | none |
| R-5 docs carry old names | fixed. README: "gặp shove", "**Preflop 15–60bb** (xấp xỉ, không phải solver đầy đủ)", "Gặp open shove", the "Push/Fold" tab with its three modes. PREFLOP.md: §4.4 node and rare-node text, §4.6 panel placement | README.md, docs/PREFLOP.md | none |

## Command results
- `npx tsc -p .`: pass
- `npm run typecheck:tests`: pass
- `npm test`: 65 files, 1148 tests passed
- `npm run build`: pass
- Browser runs (vite preview on :4177):
  - smoke.cjs 136/136
  - fix3-tester.cjs 37/37
  - p3-tester 31/31
  - p3b-tester 27/27
  - b3-tester 74/74
  - b4-tester 68/68
  - fix1-tester 34/34
  - b4-verify-final 32/32
  - fix3-poker-critic probe: `whyY` 460 (was 1302), one "xấp xỉ" leaf in view. The 4175 URL was swapped to 4177 in a temporary copy.
- Edited scripts with pre-existing failures. These are identical on a HEAD (c812c09) build served on :4178:
  - p3a-tester-stacks: 33 FAIL, the same set. The script still drives the removed stack slider, and its "converged" rule is stale.
  - p3a-tester-explore: SCRIPT ERROR "Malformed value" on the slider fill.
  - fix1-tester-explore: 1 FAIL, "B-7 UI: second round trip is stable". Its B-63 rows using "Gặp open shove" pass.

  Because the first two scripts stop early, their renamed selectors were not exercised.
- Overwritten artifact reverted: qa/reports/B-3/tester-mobile-390.png.
