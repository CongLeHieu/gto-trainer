# B-44a tester report

Worktree `/home/user/gto-trainer`, branch `claude/project-thread-plq5ll` (PR 51, head 9768d9b). Read-only on `src/`; preview on port 4173 (now stopped).

## Summary

| Check | Result |
|---|---|
| `npx tsc -p .` | pass |
| `npm run typecheck:tests` | pass |
| `npm test` | pass (91 files, 1537 tests, before my file was added) |
| `npm run build` | pass |
| `qa/scripts/smoke.cjs` against the local preview | pass (158/158, B-44 checks included) |
| Preflop Study new nodes, every hero x villain pair: HU / 6-max / 8-max / 9-max at 15 / 25 / 40 / 60bb (1580 states, `b44a-tester-explore.cjs`) | pass: no pageerror or console error; each state shows a report, a rare notice or a missing-node notice; the selected hero and villain always match the title; source is always "Dữ liệu tính sẵn" |
| Switching hero, keeping the villain, flipping role between kinds, unreached-cell detail, off-grid solves 45 / 33bb, 375px layout (`b44a-tester-probe.cjs`) | pass (two wording issues, T-1 and T-2) |
| Grid format 3 decoder: new nodes present exactly where `preflopSizes` gives a 4-bet; a format-2 file is rejected | pass (new test) |
| New edge-case tests `qa/scripts/b44a-tester-edge.test.ts` | 7/7 pass |

I found no critical or major issues.

## Findings (by priority)

### T-1 (minor): the "missing 4-bet" notice points to a node that is also missing
- **File:** `src/lib/preflopStudy.ts:404-408` (`missingNodeText`, the `vs4bet` / `vs5bet` branch).
- **Repro:** Study, then Preflop 15–60bb, any table, stack 15. Pick "Gặp 4-bet" (or "Gặp 5-bet shove"). The notice says `… (4-bet > 40% stack hoặc không có 3-bet nhỏ): 4-bet là all-in — xem "Gặp 4-bet shove".` Click "Gặp 4-bet shove": that node is missing too and shows `HJ không có 3-bet nhỏ ở 15bb …`. The same happens at 25bb for SB vs BB, where the BB has no small 3-bet (9bb > 24/3).
- **Expected:** when there is no small 3-bet (`threeBet[j] === null`), the text should send the user to a node that exists, for example "Gặp 3-bet shove" or "Gặp open raise".
- **Actual:** a dead-end hint. At 15bb this hits every seat pair (15 / 28 / 36 pairs at 6 / 8 / 9-max).

### T-2 (minor): the "Gặp 4-bet shove" missing notice talks about the hero and sends him to an opener node
- **File:** `src/components/PreflopStudy.tsx:107` (passes `villain: positionLabels(n)[responderOf(node)]`) together with `src/lib/preflopStudy.ts:407`.
- **Repro:** 8-max, 15bb, "Gặp 4-bet shove", hero HJ, opener UTG. The notice reads `HJ không có 3-bet nhỏ ở 15bb (3-bet > 1/3 stack): chỉ all-in — xem "Gặp 3-bet shove".` HJ is the hero here, not the villain. "Gặp 3-bet shove" is the opener's node: switching to it keeps HJ but makes him the opener facing a shove.
- **Expected:** wording for the 3-bettor-hero case, e.g. "Ở 15bb bạn (HJ) không có 3-bet nhỏ: 3-bet là all-in — xem 'Gặp open raise'".
- **Actual:** the current wording is confusing but not wrong in substance. `qa/scripts/b44a-tester-edge.test.ts` (last test) pins the current behaviour; update it if the text changes.

### T-3 (info, for poker-critic): at 40bb the 4-bet to size exists but is never chosen
- **Where:** shipped grid at 40bb, BB ante 1, open 2. Text: "Vì sao xấp xỉ?" item in `src/components/PreflopStudy.tsx:160` ("thường từ ≈ 40–50bb").
- **Data from the explore run:** at 40bb every existing "Gặp 4-bet" node shows the rare notice, because the opener 4-bets to size about 0.00–0.01% of hands (6-max 6/6, 8-max 15/15, 9-max 21/21). "Gặp 5-bet shove" is the same. At 60bb the small 4-bet is used, e.g. 8-max UTG vs BTN: 4-bet 23.0%, all-in 2.8%. The text describes when the 4-bet is *available*, not when it is played. A user who picks "Gặp 4-bet" at 40bb only sees rare notices. This is not a code bug.

### Other observations (no defect)
- Switching kinds keeps the hero seat and flips his role. CO on "Gặp 5-bet shove" becomes CO as the 3-bettor facing HJ on "Gặp 4-bet". "Gặp open raise" with hero BB becomes "Gặp 3-bet" with hero SB, with the note "BB không open → SB". `keepVillain` works: UTG vs CO, then hero HJ, keeps CO; then hero CO resets the villain to the default BTN.
- Unreached classes (72o in UTG vs BTN 3-bet, 60bb) are dimmed. The aria label gets "(không đến được tình huống này)" and the detail panel shows the `.pf-away` note.
- Off-grid on-demand solves of "Gặp 3-bet" took 1.8s at 45bb (4-bet 15bb in the legend) and 1.2s at 33bb (no 4-bet), with the "Giải trực tiếp" badge.
- At 375px the 8 node radios wrap inside the row (row height 111px) and the page does not scroll sideways.
- HU 60bb "Gặp 4-bet" legend shows "All-in 59bb". That is correct: it is the BB's live stack after his 1bb BB ante.

## New tests
`qa/scripts/b44a-tester-edge.test.ts`. Vitest also collects `qa/scripts/*.test.ts`, so `npm test` runs it (about 0.5s). It typechecks clean against `tsconfig.json`.
- **4-bet size properties:** across tables 2/6/7/8/9, three ante types, opens 2 and 2.5, every k and j, stacks 15–60, the 4-bet to size:
  - exists only when there is a 3-bet,
  - is strictly between the 3-bet and the effective all-in,
  - is in 0.5bb steps,
  - never disappears at a deeper stack.
- **Chip conservation:** every terminal in `PF_TERMINALS` (fourBetFold / fourBetPot / fiveBetFold / fiveBetShowdown included) conserves chips with no negative stacks, for every k/j pair (HU and 9-max with BB ante, 6-max classic, 8-max no ante), over showdown outcomes and shares 0 / 0.37 / 1.
- **Uncontested pots:** after a fold to the 4-bet the folder loses exactly his 3-bet; after a fold to the 5-bet he loses exactly his 4-bet. At the 5-bet showdown the loser keeps only the excess of his live stack.
- **`calledPot` invariants:** potEff = 2·invEff + dead, φ is in [0,1], invEff is in [inv, E], and φ never decreases as inv grows.
- **Grid format 3:** in every 40/60bb BB-ante file (all tables, all openers), the decoded `vs4betRaise` / `vs5bet` are present exactly where `preflopSizes().fourBet[j]` is non-null, with the expected action lists. A file relabelled `format: 2` is rejected.
- **Missing-node text (T-2):** pins the current `missingNodeText` output for "Gặp 4-bet shove".

## Scripts
- `qa/scripts/b44a-tester-explore.cjs [base] [tables] [stacks]`: tries every hero and villain on all 5 new nodes, writes JSONL to `/tmp/b44a-explore-*.jsonl`.
- `qa/scripts/b44a-tester-probe.cjs [base]`: hero switching, villain keep, unreached detail, off-grid solve, mobile row.
