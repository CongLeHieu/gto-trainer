# B-44a verify: tester

Worktree `/home/user/gto-trainer`, branch `claude/project-thread-plq5ll`. I did not switch branches or commit, and I did not touch `src/`. Preview ran on port 4173 and is now stopped.

## Summary

| Check | Result |
|---|---|
| `npx tsc -p .` | pass |
| `npm run typecheck:tests` | pass |
| `npm test` | pass (97 files, 1564 tests) |
| `npm run build` | pass |
| `node qa/scripts/smoke.cjs` against the local preview | pass (160/160, including "no pageerror / console errors") |
| Full Study sweep (`qa/scripts/b44a-verify-explore.cjs`): HU / 6 / 8 / 9-max at 15 / 20 / 25 / 40 / 60bb, every hero x villain on the 5 later nodes, 2000 states | pass: 0 pageerror or console errors. Each state shows a report (982), a rare notice (219) or a missing-node notice (799). The selected hero and villain always match the title. |
| T-1: the missing-node button leads to a node that exists | **fixed**: I clicked the button in all 799 missing states. Each one landed on a node that has a report or a rare notice, never on another missing notice, and the hero stayed the same. |
| T-2: the "Gặp 4-bet shove" notice for a 3-bettor hero | **fixed**: 8-max 15bb, hero HJ vs UTG now reads "Ở 15bb bạn (HJ) không có 3-bet nhỏ … xem cột All-in ở "Gặp open raise"". The button goes to "Gặp open raise" (HJ vs UTG open 2bb). |
| The T-1 case at 25bb, SB vs BB | **fixed**: "BB không có 3-bet nhỏ ở 25bb … Xem “Gặp 3-bet shove”" opens "SB vs BB 3-bet shove — 25bb" |
| `.pf-away` cells have no action bars | pass: in 982 report states, 0 `.pf-away .pf-bars > span`. The legend shows "Không đến được". |
| Villain select labels by role | pass: "Người 3-bet", "Người 3-bet shove", "Người 4-bet", "Người 4-bet shove", "Người 5-bet shove", "Người open" |
| Probe (`qa/scripts/b44a-verify-probe.cjs`): keep hero and villain, role flips, 72o unreached detail, off-grid 45 / 33bb solves (1.1–1.9 s), 375px row | pass: no regressions against the earlier probe. The detail panel reads "★ tốt nhất (giả định)", and the summary states the base ("UTG đến đây với 19.1% số tay …"). |
| BB defence in the Study UI (8-max, BB ante 1, open 2) | pass, see the table below |

### BB defence (summary line, Study UI, "Dữ liệu tính sẵn")

| Spot | Defend | Breakdown |
|---|---|---|
| 15bb vs UTG | 51.9% | Call 44.4%, All-in 7.5% |
| 15bb vs BTN | 69.4% | Call 49.3%, All-in 20.1% |
| 15bb vs SB (open 3bb) | 62.9% | Call 24.7%, All-in 38.2% |
| 20bb vs UTG | 36.8% | Call 30.1%, All-in 6.8% |
| 20bb vs BTN | 64.2% | Call 44.1%, All-in 20.0% |
| 20bb vs SB | 61.3% | Call 28.2%, All-in 33.1% |

The 15bb numbers match fixer.md (51.9 / 69.4) and the new §5.4 bands (vs BTN in [55, 80], vs UTG ≥ 35). Before the fix they were 17.7% / 41.1%. Defence falls from 15 to 20bb. That direction is plausible, but the poker-critic should judge it.

## New findings

### T-4 (minor, copy): the missing-node notice names its target twice
- **File:** `src/lib/preflopStudy.ts` `missingNodeText` (texts 2 and 4) and `src/components/PreflopStudy.tsx:263-266`, which adds the `Xem “…”` button after the text.
- **Repro:** Study → Preflop 15–60bb, 8-max, stack 15, "Gặp 4-bet", hero HJ, villain UTG.
- **Actual:** `Ở 15bb bạn (HJ) không có 3-bet nhỏ (3-bet > 1/3 stack): 3-bet là all-in — xem cột All-in ở "Gặp open raise". Xem “Gặp open raise”`. The 5-bet-shove variant is the same ("… xem cột All-in ở "Gặp 3-bet". Xem “Gặp 3-bet”").
- **Expected:** name the target once. For example, end the text at "3-bet là all-in (cột All-in)" and let the button carry the node name.

### T-5 (minor / info, UX): the no-flat-later notice shows when there is nothing to read
- **File:** `src/components/PreflopStudy.tsx:115,126`. `laterNoFlat` does not depend on `report` or `missing`.
- **Repro:** 8-max, 15bb, "Gặp 3-bet", hero UTG, villain UTG+1. The page shows the missing notice and also ".pf-noflat-later": "Range 3-bet của UTG+1 rộng hơn thực tế … nên 4-bet / all-in / call ở đây cũng lệch …". There is no chart at all.
- **Count:** 540 of the 799 missing states in the sweep.
- **Expected:** hide the notice when `missing` is set, because it describes a range that is not shown. I did not file this as a bug: the text is accurate. It is clutter.

No critical or major issues.

## Tests and scripts added (all under `qa/scripts/`; no new vitest files)
- `b44a-verify-explore.cjs [base] [tables] [stacks]`: a copy of `b44a-tester-explore.cjs` with these changes:
  - it waits for the missing notice, because `.pfs-results` is no longer rendered when the node is missing;
  - it finds the villain select by the `Người…` aria-label prefix;
  - it records `.pf-away` cells and their bars, plus the no-flat-later text;
  - it clicks the missing-node button and records where it lands.
  - The JSONL output goes to `/tmp/b44a-verify-explore-*.jsonl`.
- `b44a-verify-analyze.cjs <log>`: summarises an explore log (report / rare / missing counts, button follow-through, hero and villain consistency, `.pf-away` bars).
- `b44a-verify-probe.cjs [base]`: the earlier probe plus T-1 / T-2 at 15bb and BB defence at 15 / 20bb vs UTG / BTN / SB.
- `b44a-verify-debug.cjs`: dumps the Study DOM after it picks a node.
- Note: the old `b44a-tester-explore.cjs` and `b44a-tester-probe.cjs` no longer run as written against this build. They wait for `.pfs-results` in missing states and look up villain labels that were renamed. Use the verify copies.
