# B-81 tester report: one-click tournament range import (Ranges)

Worktree `/home/user/wt-feat-b81-range-import`, branch `feat/b81-range-import` (HEAD 1c7e7d7), spec `docs/specs/B-81.md`.
Build served with `npx vite preview --port 4173 --strictPort` (stopped at the end). No critical or major defects found.
Every spec behaviour I exercised works. I found four minor issues (one of them is also the reviewer's R-2).

## Summary

| Check | Result |
|---|---|
| `npx tsc -p .` | pass |
| `npm run typecheck:tests` | pass (also with the new test file) |
| `npm test` | pass, 67 files / 1173 tests (before my file); `tests/b81-tester-edge.test.ts` 12/12 pass |
| `npm run build` | pass |
| `qa/scripts/smoke.cjs` | pass 141/141 |
| `qa/scripts/b81-tester.cjs` | ALL PASS |
| `fix2-tester-explore` / `fix3-tester` | 29/29, 37/37 pass |
| Older Ranges scripts: fix2-tester, fix1-tester, fix1-tester-explore, b1-verify, b2-tester, b2-verify, b3-tester, p3a-tester-mobile, p3b-tester-explore, tournament-settings, ux1-tester-explore, ux1-tester | all pass (the b2-tester and p3b "FAIL" grep hits are PASS lines with "Failed to fetch" in their detail) |
| `verify-round1-extra.cjs` | 3 FAIL, outside B-81 (see "Not B-81") |
| Defaults for 12 settings profiles (both forms, imports) | pass, 48/48 |
| Every node / hero / opener / action choice (8-max at 25bb; HU at every stack; 9-max at 15 and 60bb) | pass, 481 preflop imports, 0 errors, all from the shipped grid, all < 1.5 s |
| Every Nash push seat × 10 stacks; every call pair at 10bb (8-max, 9-max, HU) | pass, 225 imports, exact captions, binary weights, AA always in |
| Overwrite confirm (Thay range / Giữ / Escape, focus) | pass |
| Huỷ during a live solve | pass |
| Tab switches / closing the form mid-import | pass |
| 390 px (confirm shown; Nash call form) | pass, scrollWidth 390, no element past the right edge |
| Keyboard only | pass |
| Console / page errors (all my runs) | none |

## Findings (ranked)

### T-1 (minor): the status "Đã nạp …" stays after the grid is cleared or painted
Same issue as the reviewer's R-2, now reproduced in the browser.
1. Open Ranges, click "Nạp từ Preflop 15–60bb", then "Nạp vào lưới" (default settings).
2. Click "Xoá lưới".

- Expected: the import's text disappears, as the caption does.
- Actual: the caption `.ri-loaded` hides, and the grid reads 0.0% combos. The `role="status"` line still says `Đã nạp BTN open 40bb (47.9% combos)`.
- Suspected cause: `src/components/RangeImport.tsx:222`. `status` falls back to `w.status`, which is set in `applyImport` (line 58) and is only cleared by `beginImport` (line 98). It is not tied to `loadedImport()` the way the caption is (line 189).
- Script: `qa/scripts/b81-tester-probe-status.cjs`.

### T-2 (minor): a pending import, or one still solving, survives a settings change and is offered against the new settings
1. Use settings with 8-max and open 2.3bb (off grid). In the Preflop form, set HJ, 15bb, and paint 72o.
2. Click "Nạp vào lưới". The confirm reads `… Thay bằng HJ open 15bb (23.3% combos)?`.
3. Open "Thiết lập giải" and set "Số ghế mỗi bàn" = 6, then Lưu.

- Actual: the confirm is still shown with the 8-max result. The settings line now reads `6-max · …` and the form has reset to its 6-max defaults (hero BTN).
- Applying it puts an 8-max range on the grid. Neither its name nor its caption (`HJ open (RFI) — 15bb — chipEV …`) carries the table size, so nothing shows the mismatch.
- The same happens when the settings change while a live solve runs: the old-settings result lands.
- The spec only drops `pending` on an owner change or a new import, so this is a spec gap, not a deviation.
- Suggestion: also drop `pending` (and ignore a running result) when `formKeyOf(settings)` or the game changes, or add the table size to the name/caption.
- Code: `src/components/RangeImport.tsx:69-76` (`currentPending`) and `:164` (`formKeyOf`).
- Script: `qa/scripts/b81-tester-explore2.cjs` section 5 (INFO line).

### T-3 (minor): the confirm text reads "Lưới đang có range (0.0% combos)" after Xoá lưới while it is pending
1. Paint 72o, then click "Nạp vào lưới". The confirm appears.
2. Click "Xoá lưới".

- Actual: the confirm stays and reads `Lưới đang có range (0.0% combos). Thay bằng BTN open 40bb (47.9% combos)?`
- The spec says the decision is made when the result arrives, so keeping the confirm follows the spec. The copy, though, contradicts itself: it says the grid has a range while it shows 0.0%.
- Suggestion: apply directly once `rangeWeight(work.range) === 0` while pending.
- Code: `src/components/RangeImport.tsx:258-261`.
- Script: `qa/scripts/b81-tester-probe-pending.cjs`.

### T-4 (minor, UX): the Nash form shows the preflop solve's progress while a preflop import runs
1. Use off-grid settings (open 2.3bb). Click "Nạp vào lưới" in the Preflop form.
2. Click "Nạp từ Nash chart" right away.

- Actual: the Nash form status reads `Đang giải… 40/2000 vòng lặp`, its "Nạp vào lưới" is disabled, and Huỷ is shown. The user cannot load a Nash chart until the preflop solve ends or is cancelled, and nothing in the form says that a *preflop* import is running.
- The result does land correctly afterwards, including when the form is closed.
- Code: `src/components/RangeImport.tsx:217-222, 250`.

## Observations (not defects)
- **Options that always import 0%.** RFI "All-in" at ≥ 25bb (every seat, 8-max and 9-max; HU from 40bb) and some "3-bet" options (for example SB/BB vs UTG at 25bb 8-max) import an empty range. The caption then says `· 0.0% combos`. The model makes no jams or 3-bets there. The UI gives no hint beyond 0.0%.
  - Over a painted grid the confirm offers `Thay bằng BTN all-in 40bb (0.0% combos)?`.
  - A product decision whether to hide or annotate empty options.
- **The Nash push range can grow from 19.5bb to 20bb.** Example: 8-max UTG 10.9% → 11.2%. This comes from the shipped chart data, not from `chartRangeAt`. Islands "20+" exist, for example A4s 8-max UTG `≤9.5, 20+` and 88 9-max/no ante UTG+1 `≤17.5, 18.5, 20+`, and `chartRangeAt` matches `formatRanges`. Probe: `qa/scripts/b81-tester-probe-20bb.mts`. This is for the poker-critic.
- **Touch size of the settings link.** At 390 px the "Thiết lập giải" link button is 86×19 px and the radios are 13×13 (their labels are the tap area). Other controls are 35–36 px tall. It is the same `.link small` style as Preflop Study's settings line.
- **Live solve.** The status goes `Đang giải…` → `Đang giải… 10/2000 vòng lặp` … → `Đã nạp CO open 30bb (32.1% combos)`.
- **Huỷ.**
  - It clears the status, enables the button and returns focus to it. The cancelled result never lands (checked 8 s later).
  - Importing the same spot again took 54 ms (worker cache).
  - Huỷ followed by a different spot lands only the new spot.
- **Overwrite confirm.**
  - Paint during the solve: the confirm appears when the result arrives, with focus on "Thay range".
  - Clicking "Giữ range hiện tại" keeps 72o and returns focus to "Nạp vào lưới".
  - Escape from "Giữ" keeps the range.
  - Pending survives two tab switches, and focus is back on "Thay range" on return.
- **Text round trip.** Lưới → text → lưới of a BB defend import (12 mixed cells) is exact.
- **Caption hiding.** Paint, Xoá lưới and Text → lưới each hide the caption.
- **RFI after a BB hero.** Switching to "Open (RFI)" from a BB hero shows SB with the note "BB không open → SB".
- **Approximation text.** Exactly one "xấp xỉ" per view. b81-tester covers this; I did not re-check it.

### Defaults checked (each profile: Preflop and Nash form state plus one import each)
- **default** (GG 8-max PKO, mid, 40bb)
  - Preflop: RFI BTN 40bb, with the PKO note.
  - Nash: push BTN 20bb, with the > 20bb note.
- **9-max BB hero, 40bb**
  - Preflop: vsRaise BB vs BTN, Defend (Call + 3-bet + All-in).
  - Nash: call BB vs SB 20bb.
- **9-max UTG, early, 80bb**: Preflop 60bb; Nash 20bb, deep note.
- **6-max BTN, 25bb**: Preflop RFI 25bb; Nash 20bb, deep note.
- **HU SB, 18bb**: Preflop RFI SB 20bb; Nash push SB 18bb, no notes.
- **HU BB, 30bb**: Preflop vsRaise BB vs SB 30bb; Nash call BB vs SB 20bb.
- **8-max PKO bubble, 28bb**: note `Bubble, PKO (Progressive KO)`; Preflop 30bb.
- **9-max stacks with hero 12bb**: Preflop 15bb with the "< 15bb" note; Nash push 12bb.
- **9-max avg 9bb**: Preflop 15bb with the short note; Nash 9bb.
- **9-max BB ante 1.5bb, 12bb** (off grid, not shipped)
  - Preflop shows the off-grid note and imports via "Giải trực tiếp" in 741 ms.
  - Nash is blocked with `Ante BB ante 1.5bb chưa có chart tính sẵn: tính ở Push/Fold → Nash chart rồi quay lại.` and the button is disabled.
- **8-max open 2.3bb**: off-grid note; live import in 929 ms.
- **6-max SB, 15bb**: Preflop RFI SB 15bb, no short note at exactly 15; Nash push SB 15bb.

## Not B-81
- **`qa/scripts/verify-round1-extra.cjs`: 3 FAIL.** The failing checks are:
  - "equity: editing hand clears result"
  - "equity: editing board clears result"
  - "trainer: F works after visiting other tabs"

  The B-81 diff changes no Equity or Trainer code (files: RangesTab, RangeImport, PreflopStudy label move, nashChart, preflopStudy, rangeImport). This round-1 script probably has expectations that later intended UI changes made stale. I did not compare it against an origin/main build.

## New tests and scripts
- `tests/b81-tester-edge.test.ts` (new, 12 tests, all passing):
  - `heroStackBb` falls back for missing, short, 0, negative, NaN or Infinity hero stacks;
  - `importDefaults` stack boundaries: 14.9 / 15 short, 20 / 20.5 deep; Nash rounding (12.25→12.5, 12.2→12) and clamping; every default is a CHART_GRID stack;
  - `nashSeats` HU and 9-max;
  - `importName` for Raise / All-in / Call / 3-bet / all-in vs and vsJam; half-bb Nash names;
  - `preflopImportWeights`: all actions sum to 1, 0.145 rounds to 0.15, empty picks; the text round trip of every 0.001 step;
  - `chartRangeAt` on 5 shipped setups: AA always in, SB 1bb push > 150 classes; island endpoints inclusive, CHART_PLUS islands cover 20.
- Scripts (all under `qa/scripts/`):
  - `b81-tester-settings.mts`: the settings envelopes for the profiles, with the expected `importDefaults`.
  - `b81-tester-explore.cjs`: the defaults per profile, plus the exhaustive preflop and Nash choices.
  - `b81-tester-explore2.cjs`: Huỷ, painting and tab switches mid-import, confirm, a settings change while pending, text round trip, 390 px, keyboard, label = aria-label.
  - `b81-tester-probe-status.cjs` (T-1), `b81-tester-probe-pending.cjs` (T-3), `b81-tester-probe-20bb.mts` (chart islands).
  - Usage: `npx tsx qa/scripts/b81-tester-settings.mts > s.json; node qa/scripts/b81-tester-explore.cjs s.json [base] [defaults|exh|all]`.
- Screenshots: `qa/reports/B-81/tester-390-preflop-confirm.png` and `qa/reports/B-81/tester-390-nash-call.png`.
- Housekeeping: the older scripts rewrote four screenshots outside B-81 (in B-3, P3-1a, P3-1b); I restored them with `git checkout`. The `bench/` changes in the worktree are not mine; they belong to the parallel performance run.
