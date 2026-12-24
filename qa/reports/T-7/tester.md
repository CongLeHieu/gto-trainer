# T-7 tester report: tournament run mode (Trainer → "Chơi cả giải")

Worktree `/home/user/wt-t7`, branch `claude/project-thread-rtof7u` (HEAD 672ecab). Preview on port 4173 (stopped when done).

## Summary

| Check | Result |
|---|---|
| `npx tsc -p .` | pass |
| `npm run typecheck:tests` (with the new test file) | pass |
| `npm test` (before the new tests were added: 111 files, 1716 tests) | pass |
| `npm run build` | pass (TourneyRun chunk 25.0 kB / 10.4 kB gzip) |
| `qa/scripts/smoke.cjs` against vite preview | pass, 172/172, no console errors |
| Browser: PKO settings note | pass |
| Browser: final table chipEV, played to the end with the S/C/F/Space keys (counter +1 per answer, Best…Blunder grades, finish text, "Giải mới") | pass (5 runs) |
| Browser: near bubble, auto model → ICM in the header, ICM hands play | pass (slow, see note N-1) |
| Browser: reload during a decision deals the same hand and prompt again | pass |
| Browser: reload after an answer keeps the decision count | pass |
| Browser: "Bỏ giải này": Cancel keeps the run, OK clears `gto.tourneyRun` and a reload shows the setup | pass |
| Browser: satellite (60 runners) from the bubble, ends with "Có vé" | pass |
| Browser: injected near-win state ends with "Vô địch!" and the 1st prize | pass |
| Browser: 6-max short-handed balancing (seats shown = balancedSeats(players left) at every decision) | pass (4 runs, e.g. 10 left→5, 8→4, 7→4, 6→6, 3→3) |
| Browser: heads-up table size (2) runs | pass in the UI, but the engine loses chips (T-1) |
| Browser: phone width 375 px (setup, decision, result + side panel) | pass, no horizontal overflow (screenshots `tester-phone-ask.png`, `tester-phone-result.png`) |
| Browser: pageerror / console errors in normal play | none |
| Engine: chips conserved on 9-max / 6-max tables | pass |
| Engine: chips conserved on heads-up tables (table size 2) | **FAIL (T-1)** |
| Engine: average stack at the start equals the chosen one | **FAIL (T-2)** |
| Engine: parseRun guards the fields the UI reads | **FAIL (T-3)** |

## Failures

### T-1 (major): on a heads-up table (table size 2) the last field player "busts elsewhere": chips disappear and the hero can win 1st without playing him
- **Repro (unit):** `npx vitest run tests/t7-tester-engine.test.ts -t "lone field"`. Settings: gg freezeout, 20 runners, table size 2, start `ftBubble` (3 left: 2 at the table, 1 in the field). Seeds 3, 31, 43, 60, 64, 203, 208 and 300 deal one walk and call `finishHand`. Each time the field player is removed and only 2 players remain, holding about 25 of the 45 chips. Example: seed 3 ends with 25.7 of 45.0 chips.
- **Repro (whole runs):** `-t "table size 2"`. 31 of 125 runs lose chips (e.g. `nearBubble#3` hand 51: 59.1 of 255 chips). `ftBubble#20` finishes `won: true` while the hero holds 22.7 of the 45 chips.
- **Repro (UI):** Thiết lập giải → 2 ghế/bàn → Chơi cả giải → "Bubble bàn cuối". After about 1 in 9 hands the field player disappears and the header's "Còn" drops from 3 to 2 with no one busting at the table. The total chips and the "TB" stack then go out of sync.
- **Expected:** busts elsewhere need an opponent who wins the chips. The field can never lose its last player, and on its own it can only lose players while it has at least two. Chips stay constant.
- **Actual:** `k = min(fieldCount, Poisson(...))` can equal `fieldCount`. The chips of the removed field are then cleared by `balance()`. If the hero is the only one left at the table, `left === 1` makes him champion.
- **Suspected:** `src/lib/tourneyRun.ts:425` (cap should be `fieldCount - 1`, or tie busts to ≥2 players per other table), `:480` (`fieldChips = 0` silently drops chips), `:432`. On 6–9-max tables this needs a Poisson draw equal to the whole field, so it is very unlikely but not impossible (no case found in 125 runs each).

### T-2 (minor): with a small field the start average is above the chosen average, so the hero does not start at the average
- **Repro:** `npx vitest run tests/t7-tester-engine.test.ts -t "average stack"`. Settings: gg freezeout, 100 runners, 8-max, avg 10bb. `bubble` seed 181 gives an average of 11.28bb. `ftBubble` seed 335 gives 12.71bb. Over 500 seeds the worst cases are +30% (8-max ftBubble), +22% (9-max ftBubble) and +50% (heads-up ftBubble).
- **Expected:** total = players left × avg (docs §7: "the hero starts at the average"; the setup line says "stack trung bình 10bb, bạn có 10bb").
- **Actual:** `fieldChips = max(total − tableChips, fieldCount × 0.5 × avg)` raises the total when the table draws big stacks.
- **Suspected:** `src/lib/tourneyRun.ts:225`. One possible fix is to rescale the table villains as in the `n === left` branch.

### T-3 (minor): a stored run missing `trail` crashes the run view on every load
- **Repro:** `npx vite-node qa/scripts/t7-tester-states.mts > /tmp/t7-states.json`, then `node qa/scripts/t7-tester-notrail.cjs /tmp/t7-states.json`. This stores a valid run without `trail` in `gto.tourneyRun` and opens Trainer → Chơi cả giải. The view shows "Đã xảy ra lỗi: Cannot read properties of undefined (reading 'map')" plus console errors. "Thử lại" and reloading do not help: the bad run stays in storage until the user clears it, and the view choice persists. A malformed `finish` (`{place:'x'}`) is accepted too and renders "Bị loại ở hạng x/1.000".
- **Expected:** `parseRun` rejects runs whose fields the UI reads, and the UI starts fresh.
- **Actual:** `parseRun` does not check `trail`, `finish`, `nextId` or `seats.length === settings.tableSize`.
- **Suspected:** `src/lib/tourneyRun.ts:532` (parseRun), crash at `src/components/TourneyRun.tsx:412`. This needs corrupted or older-schema storage, hence minor. Unit: `-t "parseRun rejects a run whose fields"`.

## Notes (not failures)
- N-1 (perf/UX, for the performance engineer): near bubble on the default 1000-runner field with the auto model (ICM, 150 paid), the first decision appeared after **31 s**. 12 hands were auto-played first, at about 2.5 s each. One later gap between screens was 21.7 s. All that time the only feedback is the "Đang chơi ván N (ICM: mỗi ván giải vài giây)…" status. Final-table chipEV hands: median 0.2 s, max 2.2 s.
- A satellite start where everyone already has a seat is rejected with a message, and Start is disabled. This was checked in the unit probe for 200 runners at ftBubble/finalTable. With 60 runners (6 seats) a final-table start is allowed, which is correct.
- One unreproduced flake in my own script ("no feedback after key"). It came from a strict-mode locator in the script: `.dr-feedback` matches both the hand feedback and `.tr-finish` when the answer busts the hero. Fixed in the script; it was not an app issue.

## New tests
`tests/t7-tester-engine.test.ts` has 25 tests. 21 pass and 4 fail on real issues; I left them failing (not `it.fails`):
- balancedSeats properties for every table size and 2..600 left.
- Whole-run chip conservation and "a win means the hero holds every chip" for table sizes 9 and 6 (pass) and 2 (**fails, T-1**).
- The lone field player on a heads-up table (**fails, T-1**).
- Field busts never exceed the field and never change its chips. `finishHand` does not mutate its input.
- `balance()`: extra villains move to the field with their chips and the hero stays. Missing seats are filled from the field, the newcomers bring exactly the field chips, ids are unique and chips are positive. The button is always on an occupied seat.
- Heads-up positions: the button is the SB and acts first. 3+ handed: the button is third from the end. A heads-up final ends 1st/2nd with the right prizes.
- Split pot (board royal flush): chips conserved, no winner. A walk pays the BB and busts nobody. Two busts in one hand take the two lowest places.
- Finishes: a hero bust takes the lowest place left and its payout. A satellite ends with a seat (prize > 0, hero still seated).
- Start average = chosen average (**fails, T-2**).
- Determinism: a JSON round trip mid-run continues with identical cards, boards and results. Dealing from copies of one state gives the same plan. parseRun accepts a finished run, rejects broken runs, and should reject a missing `trail` or malformed `finish` (**fails, T-3**). runSummary of a busted hero gives 0bb.

## Scripts (qa/scripts/)
- `t7-tester-probe.mts`: engine probe over event × table size × start × 40 seeds (`npx vite-node`).
- `t7-tester-envelopes.mts`: settings envelopes (default, heads-up, 6-max, satellite, PKO) for the browser script.
- `t7-tester-browser.cjs`: browser scenarios: `pko`, `ftChip`, `bubbleIcm`, `sat`, `hu`, `six`, `phone`.
- `t7-tester-states.mts` + `t7-tester-stored.cjs`: injected stored runs (near win, missing trail, bad finish).
- `t7-tester-notrail.cjs`: T-3 repro.
