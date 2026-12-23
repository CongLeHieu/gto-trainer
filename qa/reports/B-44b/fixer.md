# B-44b fixer report

Checkout /home/user/gto-trainer, branch claude/project-thread-plq5ll (HEAD 875aaaa). No branch switch, nothing committed.
Inputs: qa/reports/B-44b/{tester,poker-critic,reviewer,performance,ux-critic}.md, docs/PREFLOP.md §9.5.

**chipEV output is unchanged.** The shipped grid was not regenerated. `tests/p3-grid.test.ts` (fingerprint + files) and
`tests/p3-fix.test.ts` (golden) pass as they are. P-1 touches only the non-linear (ICM) path. F-3 zeroes constants
that are never read.

## Findings → status

| ID | Sev | Status | Files changed | Test |
|---|---|---|---|---|
| P-1 SRP carries no stack risk under ICM | major | **fixed** (threshold choice below) | src/lib/preflop.ts (lottery), PreflopStudy.tsx ("Vì sao xấp xỉ?"), docs/PREFLOP.md §9.5 | tests/b44b-fix.test.ts "P-1" (BB total defence does not rise under ICM at the FT: 15bb vs BTN, 20bb vs SB); tests/b44b-icm.test.ts WTA 15bb (the SRP stack-off is chipEV-neutral, < 1e-8) |
| P-2 later openers chipEV, bias not stated | minor/major | **fixed**: full ICM chain by default when ≤ 2 openers act after the hero (CO/BTN/SB); for earlier openers the copy states the bias direction and size | src/lib/preflopIcm.ts (`PF_ICM_FULL_CHAIN_MAX`, `preflopIcmFullChain`), preflopService.ts, PreflopStudy.tsx, PREFLOP.md | b44b-fix "P-2 / R-3" (policy, service BTN = lib full chain to 1e-9, UTG+1 chain 'chipEV') |
| P-3 "stack mọi người bằng nhau" | minor | fixed: only the table is uniform; the field uses the stage's average stack, shown on each ICM answer | preflopStudy.ts `icmSituationText`, PreflopStudy.tsx | b44b-fix "ICM copy" |
| P-4 EV unit is bb-eq | minor | fixed (header "EV ICM (bb tương đương, so với fold)") | PreflopStudy.tsx | smoke (column header) |
| P-5 / R-1 merged-field flag never shown | minor | fixed: shown on the ICM situation line. Documented as per table (the evaluations are shared by the table's openers). F-3 keeps never-played terminals out of the flag | PreflopStudy.tsx, preflopService.ts (doc), PREFLOP.md | — (UI) |
| P-6 different reaching ranges; "risk premium" wording | minor | fixed: after the hero's own action the line adds "% của range đến được tình huống trong từng mô hình (hai range khác nhau)". Docs and test comment now say: same bust risk, the difference is fold equity | preflopStudy.ts, tests/b44b-icm.test.ts, PREFLOP.md | b44b-fix "T-2 / P-6" |
| P-7 fold-EV fallback for unreached hands | minor (cosmetic) | documented, not changed: the fallback is used only when no opener hand reaches the node, so there is no continuation to use; every action gets the same value (EV vs fold 0, greyed out) | PREFLOP.md §9.5 | — |
| T-1 duplicate "ICM không áp dụng:" | minor | fixed (`icmOffText` adds the prefix only when missing) | preflopStudy.ts, PreflopStudy.tsx | b44b-fix "ICM copy" |
| T-2 "chipEV 0.0%" on unreached chipEV node | minor/major | fixed: `chipReach` 'none' / 'rare' → "chipEV không đến được tình huống này…" / "chipEV hiếm khi đến tình huống này (x% tay)…" | preflopStudy.ts | tests/b44b-edge.test.ts (tester's test, failing before, **passes now**, unchanged) + b44b-fix |
| T-3 / R-2 ICM choice kept silently; chipEV radio no-op | minor | fixed, one behaviour: the ICM choice is remembered, and while ICM does not apply the reason reads "… Đang hiển thị chipEV; ICM bật lại khi áp dụng được." The chipEV radio also stores on click, so picking it always sticks. The Notices hint no longer points at a disabled option | PreflopStudy.tsx | — (UI) |
| R-3 chain recomputed per request | minor | fixed: `chains` LRU(8) per (game, ICM game, chain kind); `preflopFoldValue(…, memo)` starts at the deepest cached opener | preflopIcm.ts, preflopService.ts | b44b-fix memo test (same values, later opener needs no profile) |
| R-4 grid failure → silent chipEV solves | minor | fixed (fail fast): ICM requests use `get(…, gridOnly)`. A grid setting whose file cannot be used throws `ICM_GRID_FAILED` ("ICM cần dữ liệu tính sẵn của bàn này nhưng không tải / đọc được (mạng?) — thử lại sau, hoặc xem chipEV.") | preflopService.ts | b44b-fix "R-4" (offline fetch → rejects in < 2 s) |
| R-5 weak WTA test | minor | fixed: fixed 200 iterations, target 0, < 1e-8 on strategies **and EVs** of every node; cases 6-max 20bb, 15bb (SRP stack-off), 60bb (4-bet to size, mixtures) | tests/b44b-icm.test.ts | itself (3 cases pass) |
| R-6 responder fold value ignores own blockers | minor | documented (§9.5 + "Vì sao xấp xỉ?") | PREFLOP.md, PreflopStudy.tsx | — |
| R-7 unused lotteries | minor | fixed by F-3 | src/lib/preflop.ts | covered by WTA + p3-grid/golden |
| F-1 bundle budgets | medium | fixed: re-based at 1.15x of the post-fix sizes, with reason `_doc_b44b_fix`; new budget bundle.preflopIcm.js | bench/budgets.json | — |
| F-2 ICM evals on icmPool | medium | **deferred** (BACKLOG B-44b deferred) | docs/BACKLOG.md | — |
| F-3 lazy terminals patch | low-med | fixed (patch applied, tidied with a shared zero helper and a comment) | src/lib/preflop.ts | p3-grid, p3-fix golden, b44b-* |
| F-4 cost numbers in §9.5 | low | fixed with perf's measurements and the post-fix bench | PREFLOP.md | — |
| F-5 summation-order drift | info | no action (grid already regenerated in 875aaaa) | — | — |
| F-6 cooperative cancel + chain progress | low | **deferred**. The status line now says "bước 1: giá trị fold theo ICM…" during the chain | BACKLOG | — |
| F-7 warm start | info | **deferred** | BACKLOG | — |
| F-8 / F-9 | info | no action (F-9 is inherited from main, needs its own re-base task) | — | — |
| U-1 moved ring invisible | critical | fixed: corner flag `::after` above the bars in var(--brand) with a dark drop-shadow edge; swatch matches; copy "(◥ ở góc ô)" | preflop.css, preflopStudy.ts | smoke: "moved cells show the corner flag (::after) and match the comparison line" |
| U-2 stale TabIntro | high | fixed: "Preflop 15–60bb có chipEV và ICM (chưa tính bounty)" (B-66 limit is 220 chars) | TabIntro.tsx | tests/b66-tester (length) |
| U-3 headers | high | fixed: "Tần suất ICM \| Tần suất chipEV \| EV ICM (bb tương đương, so với fold)", parenthetical on a second line; chipEV model "Tần suất \| EV (so với fold)" | PreflopStudy.tsx | smoke ("Tần suất chipEV") |
| U-4 375px detail table | high | fixed: star-only best column ≤ 480px (words visually hidden, still read by screen readers), header "Q5s · 4 combo". Measured scrollWidth 309 = clientWidth 309 at 375px | PreflopStudy.tsx, preflop.css | browser check |
| U-5 disabled reason | medium | fixed: `aria-describedby` to the reason (or to the note when ICM is on), muted `not-allowed` label, no `title`, actionable copy "chọn 15, 20, 25, 30, 40, 50 hoặc 60bb" | PreflopStudy.tsx, preflop.css, preflopStudy.ts | b44b-fix "ICM copy" |
| U-6 comparison line | medium | fixed: "chipEV → ICM: Raise 40.5% → 41.5% · … · Fold … (+d điểm % when ≥ 5)"; plays first, fold last | preflopStudy.ts | b44b-icm (format), smoke |
| U-7 which ICM situation | medium | fixed: line under the title "ICM · Bubble · còn 165/1000 người · bàn này stack đều 25bb, các bàn khác theo stack trung bình 40bb", captured at request time so a stale answer keeps its own | PreflopStudy.tsx, preflopStudy.ts | b44b-fix, smoke |
| U-8 cryptic note / status | medium | fixed: "Tính trên máy bạn (vài giây). Các vị trí open sau người open cũng tính theo ICM." / "Xấp xỉ: các vị trí open sau người open vẫn theo chipEV, nên range open ICM hơi chặt hơn thực tế." plus a "Vì sao xấp xỉ?" link-button (opens and scrolls). Status "bước 1: … / bước 2: x/y vòng lặp" | PreflopStudy.tsx | — |
| U-9 22px touch targets | medium | fixed: 40px on `pointer: coarse` (measured 40px at 375px); chosen model shown in brand bold | preflop.css | browser check |
| U-10 one-tap Bubble notice | low | **deferred** (PM question: ICM default from nearBubble) | BACKLOG | — |
| U-11 silent drop of ICM | low | fixed with R-2 (the "Đang hiển thị chipEV…" note) | PreflopStudy.tsx | — |
| U-12 naming vs push/fold | low | **deferred** | BACKLOG | — |
| U-13 fieldset / legend | low | fixed: `<fieldset class="pf-model"><legend>Mô hình:</legend>`, legend inline, labels full width ≤ 400px | PreflopStudy.tsx, preflop.css | browser check |
| poker-critic Ideas 1–5 | — | **deferred** (BACKLOG) | BACKLOG | — |

## P-1: the threshold decision

I used the poker-critic's formula unchanged. Under non-linear payoffs only, a called SRP gets a stack-off part. With
p' = (s·pot + E − inv)/potAI:
`c0 = (1−φ)uB + φ(sd_lose + (E−inv)/potAI·(sd_win − sd_lose))` and
`cS = (1−φ)(uA−uB) + φ·pot/potAI·(sd_win − sd_lose)`, with `mix` false.

For the weight I kept the existing rule, φ = clamp(1 − spr/commitSpr), commitSpr 3. This is the variant the critic
measured. I did not add a separate `commitSprIcm` of 4–5. I measured 4: the BB then flats only 4.9% vs the BTN and
0.2% vs the SB at the 15bb final table. That is implausible, and the critic notes the two-point all-in lottery is
already the high-variance end. The cost of keeping 3: at ≥ 20bb (SRP SPR ≈ 3.3) SRPs still carry no ICM stack risk.
This is stated in "Vì sao xấp xỉ?" and in PREFLOP.md §9.5, and listed as "P-1 rest" in the backlog. The rule needs no
new constant, so `RealizationModel` and the grid fingerprint are untouched.

## Before / after (poker-critic script `qa/scripts/b44b/icm-compare.ts`, default settings, freezeout as in the script)

"before" = 875aaaa (later openers chipEV). "after" = this tree, with the chain the app now uses: full ICM for BTN, and
the SB is exact either way. BB def = call + 3-bet/jam, as % of all hands.

| Spot | chipEV | ICM before | ICM after |
|---|---|---|---|
| 9-max FT 15bb, BB vs BTN raise | call 50.3 / jam 20.0 → **def 70.3** | call 65.9 / jam 8.1 → **def 74.0** | call 19.2 / jam 19.1 → **def 38.3** |
| 9-max FT 15bb, BB vs SB raise | call 25.7 / jam 38.0 → def 63.7 | call 47.1 / jam 19.8 → def 66.9 | call 9.5 / jam 38.6 → def 48.1 |
| 9-max FT 20bb, BB vs BTN raise | call 44.1 / jam 20.0 → def 64.1 | call 50.7 / jam 8.7 → def 59.4 | call 50.9 / jam 8.8 → def 59.7 (SPR ≥ 3: P-1 inactive; the change comes from the full chain) |
| 9-max FT 20bb, BB vs SB raise | call 28.5 / jam 33.1 → **def 61.6** | call 52.5 / jam 15.8 → **def 68.3** | call 23.4 / jam 26.9 → **def 50.3** |
| 9-max FT 20bb, SB open (fold / raise / jam) | 39.8 / 32.7 / 27.5 | 37.9 / **61.0 / 1.1** | 26.1 / 22.0 / **51.9** |
| 9-max FT 15bb, SB open | 34.9 / 12.0 / 53.1 | 29.7 / 47.1 / 23.2 | 21.7 / 14.3 / 64.1 |
| 9-max FT 15bb, BTN open | 59.9 / 18.1 / 22.1 | 63.0 / 22.6 / 14.5 | 55.8 / 12.2 / 32.0 |
| 6-max bubble 20bb, BTN open | 59.0 / 38.5 / 2.5 | 53.1 / 22.7 / 24.2 | 53.1 / 22.7 / 24.2 |
| 6-max bubble 20bb, BB vs BTN raise / vs jam | def 64.1 / call jam 26.7 | def 56.7 (call 52.0, jam 4.7) / 6.3 | def 56.8 (call 52.1, jam 4.7) / 6.3 |

- Total BB defence no longer rises under ICM at the final table.
- The SB at ≤ 20bb FT jams instead of min-raising into a risk-free SRP. Push/fold ICM jams 74% from that seat; we now
  jam 52%.
- The 6-max 20bb bubble spot is unchanged: SPR 3.27, so P-1 does not apply, and the full chain moves it < 0.3%.
- Full chain vs the old approximation at BTN 9-max FT 15bb: open TV 1.67% (the critic measured 5.0% with the old SRP).
  The fold value is 15.073 instead of 15.104, which confirms the bias direction: the approximation is too high, so the
  opener is too tight.

## Performance (after the fixes, `BENCH_ONLY=preflopIcm`, budgets unchanged)

| id | after | budget | perf before (875aaaa) |
|---|---|---|---|
| preflop.icm.9max.nearBubble.60bb.utg | 4,709 ms | 8,000 | 4,223 (host noise; no F-3 savings at 60bb) |
| …utg.nextOpener | 1,347 ms | 2,200 | 1,290 |
| preflop.icm.9max.bubble.30bb.utg | 2,955 ms | 5,500 | 3,454 |
| preflop.icm.9max.bubble.30bb.btn | 2,162 ms (now with the full chain: + the SB ICM solve) | 3,600 | 2,062 |
| preflop.icm.9max.finalTable.30bb.utg | 933 ms | 1,400 | 842–919 |

Full-chain CO (two extra ICM solves, the costliest full-chain opener), cold: 9-max bubble 30bb 2.8 s, nearBubble 60bb
3.7 s, FT 30bb 0.8 s, FT 60bb 1.0 s.

A full chain for every opener would cost 9-max FT 30bb UTG ≈ 4.4 s vs 0.9 s (over its 1.4 s budget), and 9-max bubble
30bb UTG ≈ 6.1 s. That is why early openers keep the chipEV chain until F-2.

Bundles after the fixes (KB raw / gz) → new budgets:
- preflopService 33.21 / 13.65 → 38.2 / 15.7
- PreflopStudy.js 20.75 / 7.79 → 23.9 / 9.0
- PreflopStudy.css 3.38 / 1.19 → 3.9 / 1.37
- preflopStudy.js 13.81 / 6.11 → 15.9 / 7.0
- preflopIcm.js 1.30 / 0.78 → 1.5 / 0.9 (new)
- pushfoldMulti unchanged (13.27 / 5.96, within 14 / 6)

## Deferred (added to docs/BACKLOG.md "## Next" → B-44b deferred)

- F-2: ICM evaluations on icmPool, or a prefetch of the table's multisets. After that, the full chain could become the
  default for every opener.
- F-6: cooperative cancel + chain progress.
- F-7: warm start.
- U-10: one-tap "Xem theo ICM" from the Bubble notice; PM to decide on ICM as the default from nearBubble.
- U-12: one comparison language for push/fold and preflop.
- poker-critic Ideas 1–5.
- P-1 rest: a calibrated SRP stack-off under ICM at ≥ 20bb.

## Files

- src/lib/preflop.ts: P-1 ICM SRP stack-off; F-3 lazy terminals; header comment.
- src/lib/preflopIcm.ts: full-chain policy, `preflopFoldChainNeed`, memoised `preflopFoldValue`.
- src/lib/preflopService.ts: chain cache, full chain, `chain` in `PreflopIcmInfo`, `gridOnly` / `ICM_GRID_FAILED`.
- src/lib/preflopStudy.ts: `icmComparison` reach states / `ownRanges`, new line format, `icmOffText`, `icmSituationText`.
- src/components/PreflopStudy.tsx, preflop.css, TabIntro.tsx: U-1…U-13, R-1, R-2, copy for P-1 / P-2 / P-3 / R-6.
- tests/b44b-icm.test.ts: R-5, P-6 comment, U-6 format.
- tests/b44b-fix.test.ts (new): 11 tests.
- tests/b44b-edge.test.ts: the tester's file, unchanged, now green.
- qa/scripts/smoke.cjs: B-44b check updated, plus the corner-flag check.
- bench/budgets.json: F-1 re-base.
- docs/PREFLOP.md §9.5; docs/BACKLOG.md.

## Final command results

- `npx tsc -p .`: pass
- `npm run typecheck:tests`: pass
- `npm test`: 103 files, **1648 / 1648 passed** (including tests/b44b-edge.test.ts, which failed on purpose before)
- `npm run build`: pass
- Smoke: `node qa/scripts/smoke.cjs http://localhost:4177/` → **163 / 163 passed**, no pageerror or console errors.
  - Port 4173 was already held by a preview server I did not start (PID 9142, started 03:18, before this round), so I
    served my build on 4177 and stopped only that preview. PID 9142 is still running.
- Browser check (375×812 touch, 1280×800):
  - no horizontal scroll in the detail table at 375px;
  - model labels 40px on touch;
  - corner flags visible on moved cells;
  - `aria-describedby="pfs-model-off"` on the disabled ICM radio;
  - no console errors.
