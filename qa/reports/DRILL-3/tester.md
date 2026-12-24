# DRILL-3 tester report

Branch `claude/project-thread-88name` at `fee205f`. Result: one minor finding (T-1), no critical or major ones.

## Summary

| Check | Result |
|---|---|
| `npx tsc -p .` | pass |
| `npm run typecheck:tests` | pass |
| `npm test` | pass, 113 files, 1,757 tests (468 s on the shared machine) |
| `npm run build` | pass |
| `qa/scripts/smoke.cjs` on port 4173 | pass, 172/172 |
| Generation probe: 135,120 spots over event types, fields 2–1,000, tables 2/6/7/8/9, custom payouts, 1–12 satellite seats, Cấp 1–4 | pass |
| `rescaleStacks`, 20,000 random cases | pass: total, bounds, fixed seats and stack order all kept |
| Real solves, 25 configs, 8–20 solves each | pass: every config gives hands; no hard hand dealt at Cấp 1 |
| Final table note in Tự chọn | pass: "từ 3 đến N" for 9, 8 and 6 seats; none heads-up |
| Final table run, 8-max, 16 hands | pass: 3- to 8-handed, open 8 / call 8 |
| Cấp 1 run, 12 hands | pass: BTN / SB, 8–12.5bb, all mid stage |
| Both node types, mid 6-max, 20 hands | pass: open 11 / call 9 |
| Console and page errors in these runs | none |
| "Bàn N người" note in small fields | **fail, T-1** |

## Finding

### T-1 (minor): the table-size note is wrong for small fields
The note states one table size, taken from the fewest players left. Players left are now drawn per spot, so the size varies.

Steps: Trainer, settings Freezeout with the field below, Độ khó "Tự chọn", choose the stage and seats, start and play 12 hands.

| Field, stage, seats | Note shown | Tables dealt |
|---|---|---|
| 100, ITM, 8-max | "có thể chỉ còn 10 người … drill chơi bàn 5 người" | 5-, 6- and 8-handed (10–15 left) |
| 18, mid, 6-max | "có thể chỉ còn 8 người … drill chơi bàn 4 người" | 5- and 6-handed (9–11 left) |
| 100, bubble, 8-max | none | 8-handed (16 left) and 6-handed (17 left) |

- Expected: the note gives the range of table sizes, and appears whenever some spots are short-handed.
- Cause: `src/components/DrillTab.tsx:518`; `seats` (line 420) is `drillSeats(left)` for the low end only. The size does not grow steadily
  with players left (16 gives 8, 17 gives 6), so a fix must look at the whole range, not just its two ends.
- Fields of 1,000 are not affected. The tables dealt are correct; only the text is wrong.
- Repro: `drill3-tester-note-settings.mts`, then `drill3-tester-note.cjs /tmp/drill3-note-settings.json`.

## Observations (not bugs)
- **Cấp 1 without bounties can have a single fold hand class.** This happened in 5 of 8 heads-up spots, 2 of 14 at 6-max and 2 of 9 at
  9-max (1,000-runner freezeout). Half the deals of such a spot are that one class. The design review accepted about 2–4 classes at the SB.
- **Heads-up tables cannot always reach seats × average**, because the hero and shover stacks are fixed. The same happens in the early
  stage and in some 3-left mid spots of tiny fields. The code comment says so. Final tables with 3 or more players always reached it.
- **Some solves give no hand.** The highest rates were 5 of 19 (satellite 45 bubble) and 2 of 8 (PKO 12 mid). With 4 attempts, a
  "no spot" error should be under 1%; that is an estimate from small samples, and none appeared in the browser.

## Not covered
- No unit tests were added: this round allowed writing only under `qa/`.
- The browser runs with small fields were freezeout only. SNG, satellite and custom payouts were checked by script, not in the browser.

## Scripts (in `qa/scripts/`)
`drill3-tester-probe.mts`, `drill3-tester-yield.mts`, `drill3-tester-ui.cjs`, `drill3-tester-note-settings.mts`, `drill3-tester-note.cjs`
