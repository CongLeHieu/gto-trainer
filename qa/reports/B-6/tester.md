# B-6 tester report: tournament drill ("Drill giải đấu")

Worktree `/home/user/wt-B-6`, branch `feat/B-6-tournament-drills` (HEAD 157859c). Preview ran on :4173 and was killed when done. No `src/` changes and no commits.

## Summary

| Check | Result |
|---|---|
| `npx tsc -p .` | pass |
| `npm test` (before my tests) | pass, 25 files / 432 tests |
| `npm test` (with `tests/b6-drill-edge.test.ts`) | **2 failures**: T-1 and T-2 (real bugs, left failing on purpose) |
| `npm run build` | pass (DrillTab chunk 24.2 kB, 9.65 kB gzip) |
| `qa/scripts/smoke.cjs` | pass, 125/125 |
| `qa/scripts/b5-tester.cjs` (regression) | pass, 62/62 |
| `qa/scripts/b4-tester.cjs` (regression) | pass, 68/68 |
| `qa/scripts/b6-tester.cjs` (new, drill mode) | 78/79: only T-1 fails |
| Config panel: 4 stages, 5 table sizes, auto/chipEV/ICM summary, min>max / <2 / >20 / empty stack errors, no node type, PKO disabled with equal stacks, Start disabled while invalid | pass |
| Table view: seat count, hero/shove/fold/chờ statuses, bounties on every seat (PKO), effective stack in prompt, HU and 9-max 20bb / 8-max 2bb | pass |
| Hero cards: 2 distinct valid cards | pass |
| Keys: S (open only), C (call only, also Shift+C), F; S on a call node, C on an open node, X, Ctrl+S ignored; Space/Enter only after an answer; Space on a focused "Tiếp" advances once; no keys before Start; R does nothing in drill mode, S does nothing in RFI mode | pass |
| Feedback: grade, EV play/fold, diff sign matches best action, loss = \|diff\|, ICM % pool / buy-in / bb-equivalent, why lines (equity vs break-even, shove fold-equity, ICM bubble factor, bounty), no NaN/undefined, mini grid with 1 highlighted cell | pass |
| Session stats (count, grade counts, ICM pool loss), "Phiên mới" resets and starts a new session_id | pass |
| History when signed out: localStorage has every decision, grouped by session / stage / node, survives reload | pass |
| Corrupted storage (non-JSON, object, mixed bad rows, 2000 rows, setItem throwing) | pass: no page errors, bad rows dropped, list rewritten capped to 500 |
| Next spot solved ahead of time: Enter after 3 s shows the next spot in 22 ms | pass |
| Cancel during the first solve and during next() → "Đã huỷ" + Thử lại → retry solves | pass |
| Tab switch keeps the running spot and session | pass |
| Mobile 390px: config, 9-seat PKO table, feedback + grid have no horizontal overflow; buttons 36px high (screenshot `qa/reports/B-6/tester-mobile.png`) | pass |
| Old RFI drill (R / F / Space, counter) | pass |
| pageerror / console errors (all scripts) | none |

## Failures

### T-1 (major): SNG settings make Bubble (and some 9-max) drills impossible; the error only shows after Start and "Thử lại" fails the same way every time
Steps:
1. Thiết lập giải → event type "Sit & Go (1 bàn)" (GG preset, 8-max; fieldSize becomes 8). For a scripted repro, `qa/scripts/b6-tester-sng-settings.json` written to `localStorage['gto.tournamentSettings:anon']`.
2. Trainer → Drill giải đấu → Giai đoạn = Bubble, Bàn = 6-max → "Bắt đầu drill" (the button is enabled and no config error is shown).

Expected: either the config is rejected up front with a clear message (or the table size is capped to the players left), or a spot is generated.
Actual: `Lỗi khi giải: Số người còn lại (4) phải ≥ số người ở bàn (6). Bấm Thử lại để thử lại.` "Thử lại" gives the same error forever. The text also wrongly presents a config problem as a solver error.
Scope (probe over 4 sites × 7 event types × 4 stages × 5 table sizes × models × stack modes): every failure is `sng` with an ICM model (auto or icm): bubble at 6/7/8/9-max for every site, plus at 9-max on GG (8-player field) early (icm), itm and finalTable. chipEV never fails. Every other event type passes.
Suspected: `src/lib/drill.ts:93` `drillConfigErrors` only looks at the config, not at the settings (players left vs table size); `src/lib/drill.ts:186` throws the `gameFromSettings` error (`src/lib/pushfoldMulti.ts:851`) at solve time. The SNG bubble preset (`withStage`) leaves fewer players than seats.
Test: `tests/b6-drill-edge.test.ts` › "a config without drillConfigErrors generates a spot for every site × event type × stage × table size" (fails, 19 combos for GG alone).

### T-2 (minor): double period and repeated wording in drill error messages
Steps: Bàn = Heads-up, Stack 2–2, "Mọi người cùng stack", click Tiếp a few times (no spot with a real decision after 4 tries).
Actual: `Lỗi khi giải: Không tìm được tình huống … hoặc loại tình huống.. Bấm Thử lại để thử lại.` The message ends with "..", and "Bấm Thử lại để thử lại" repeats itself. A config error that is not a solver error also gets the "Lỗi khi giải" prefix.
Suspected: `src/lib/workerError.ts:16` appends `. Bấm …` to messages that already end with "."; the message comes from `src/components/DrillTab.tsx:77`.
Test: `tests/b6-drill-edge.test.ts` › "worker error message has no double period …" (fails).

### Observations (not counted as failures)
- `start()` (`src/components/DrillTab.tsx`, `ctl = new AbortController()`) does not abort the previous controller, and next-spot jobs run without a signal, so a replaced solve keeps running in the serial worker. I measured no visible delay (all spots solve in under 1 s: restart while loading 0.68–0.76 s vs 0.55–0.67 s fresh; `qa/scripts/b6-tester-probe-stale.cjs`). This only matters if solves get slower.
- Local history accepts any finite non-negative `ev_loss_bb`, so edited storage shows `1e+308` in history. Cosmetic, and only possible with tampered storage.
- In an open spot at UTG the prompt says "Mọi người fold tới bạn" although nobody has acted yet (wording).

## New tests and scripts
- `tests/b6-drill-edge.test.ts` (25 tests, 23 pass, 2 fail = T-1 and T-2): config space vs generateSpot (T-1); drawStacks with no whole bb in range, sub-0.5bb random range, min = max; node counts incl. heads-up; PKO switching event type / off / equal stacks; same spot for the same seed and the candidate list is a permutation of all nodes; grade boundaries (exact 0.05/0.3/1, bubble 0.15/0.5, mixed freq exactly 0.25 vs 0.2499); equal EVs → Best for both answers; freqChosen; ICM chip-value scaling and null pool units in chipEV; non-finite EV throws; dealt cards always distinct and of the dealt class (2000 deals); readRecord wrong shapes; parseLocalHistory with null/primitives; appendLocalHistory leaves its input unchanged; accuracy clamp; history 5-session cap ordered by last decision; heads-up solved spots (both node types, finite scores); drillRecord JSON round trip; why lines with no NaN; `signed` near zero; error text (T-2).
- `qa/scripts/b6-tester.cjs`: browser test of the drill mode (results in `qa/scripts/b6-tester-results.json`).
- `qa/scripts/b6-tester-probe.mts`: config-space + extreme-spot probe (renamed so `npm test` does not pick it up).
- `qa/scripts/b6-tester-probe-hu.cjs`: heads-up / 2bb / 20bb spots in the browser.
- `qa/scripts/b6-tester-probe-stale.cjs`: timing of replaced solves.
- `qa/scripts/b6-tester-sng-settings.json`: SNG settings envelope for the T-1 repro.
