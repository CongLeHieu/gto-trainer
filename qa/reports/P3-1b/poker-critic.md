# Poker-critic: P3-1b shipped preflop grid (B-43), §8.6 validation

- **Worktree:** `/home/user/wt-P3-1b`, branch `feat/P3-1b-preflop-grid` at dcc20e0, grid `df9ff312dc`. Read-only: nothing in `src/`, `docs/` or `public/` was edited.
- **Dashboard:** `npm run build:preflop -- --check` (1.8 s). It reports 189 files, 1,004.6 KB gz, max 11.1 KB gz, worst decoded exploitability 0.000893 bb, at most 810 iterations, **trend checks 3159/3159 pass**, and **§5.4 bands: all pass**.
- **Scripts** (all under `qa/scripts/`; each runs with `npx vite-node <script>` and takes ≤ 20 s):

| Script | What it checks |
|---|---|
| `pc-P3b-bands.mts` | Every §5.4 band at all 7 stacks, not only 25 / 40. Also 11,178 extra trend checks over every family. |
| `pc-P3b-p1.mts` | The P-1 fix: shown EV vs EV under best-response continuations, bucketed by own frequency, on live solves and grid openers. |
| `pc-P3b-p1-examples.mts` | The original dogfood examples (BTN 25bb 54s / 32o …). |
| `pc-P3b-stale-scan.mts` | Every shipped opener (945): stale EVs just above ε. |
| `pc-P3b-star.mts` | Every shipped opener: ★ flips from stale continuations, and dominated "slivers". |
| `pc-P3b-live-sliver.mts` | Slivers in the grid vs live solves at 0.002 and 0.001. |
| `pc-P3b-canon.mts` | 6 / 7 / 8-max served from `ring` (through `preflopService`) vs a direct n-max solve; labels; equities. |
| `pc-P3b-round.mts [n]` | (`BUILD=1` compares at the build target.) Rounding: ★ on 0% actions, ★ grid vs live, pure/mixed, tooltip percentages. |
| `pc-P3b-jamev.mts` | ΔEV grid vs fresh at shown facing nodes, by the opener's range size. |
| `pc-P3b-jamrange.mts` | Composition of small open-jam ranges. |
| `pc-P3b-b62.mts` | The B-62 copy claim (share of opens facing an all-in; suited connectors vs offsuit Kx / Qx) at 20–60bb. |

- **References:** Tier B, validation only, recalled as approximate bands. Nothing was copied. These are the same bands as the P3-1a report.
  - 8-max, BB ante, 2bb opens, 20–40bb: RFI UTG ≈ 14–19%, CO ≈ 28–34%, BTN ≈ 40–50%.
  - BB defence: vs BTN ≈ 60–75%, vs UTG ≈ 35–45%.
  - SB vs BTN reshove at 25bb ≈ 15–20%.
  - At 40bb the BB 3-bets vs BTN mostly with a small size (≈ 10–14%) and jams little (≈ 2–6%).
  - BB defence vs a 2.5bb BTN open is ≈ 8–12 points below the defence vs 2bb.

## Verdict: **not blocking**

**No band fails and no trend is inverted.**
- The dashboard passes 3,159/3,159 trend checks.
- My extra checks pass 11,178/11,178:
  - RFI non-decreasing by position (every family and stack);
  - BB defence vs BTN > vs UTG;
  - AA / KK / QQ / AKs always played;
  - the jam *share* of RFI non-increasing in stack (the spec's wording);
  - reshoves non-increasing in stack;
  - RFI no wider with a bigger open.
- Every §5.4 band passes at **all** grid stacks, including the ones `--check` does not run (15 / 20 / 60bb: AA / KK, BB defence vs BTN in [55, 78], the 60bb reshove caps).
- The only §5.4 item not literally met is a tree rule, not a band (P-8).

**The P-1 fix is verified** on live solves and on the shipped data. **Canonical keys are verified.** Neither has a defect.

The deviations below feed B-44 / B-47 / B-49. Two of them, P-1 and P-2, are content a student will notice at 40–60bb and at 2.5bb opens.

### Dashboard vs references (8-max-equivalent, BB ante 1bb, open 2bb unless stated)
| Metric | 25bb | 40bb | Reference | Status |
|---|---|---|---|---|
| RFI UTG / CO / BTN | 17.1 / 31.7 / 41.3 | 19.5 / 36.2 / 47.8 | 14–19 / 28–34 / 40–50 | In band; UTG 40–60bb is 0.5–1 point wide (known, B-47) |
| SB RFI (raise-only 3bb) | 60.7 | 61.9 | No limp: not comparable (B-46) | Labelled |
| BB defence vs BTN (call / 3-bet / jam) | 65.7 (47.1 / 0.0 / 18.6) | 70.2 (55.1 / 0.1 / 14.9) | 60–75; at 40bb mostly small 3-bets, jam ≈ 2–6 | Total in band; **40bb composition off** (known B-44, was 14.4% jam) |
| BB defence vs UTG | 38.8 | 43.6 | 35–45 | In band |
| BB defence vs CO | 59.8 | 63.3 | ≈ 50–65 | In band |
| SB vs BTN 3-bet + jam | 0.0 + 29.6 | 10.3 + 16.1 | 25bb jam 15–20; 40bb 3-bet ≈ 12–16, jam ≈ 3–8 | **Jam high** (known P3-1a P-2, B-47) |
| BB vs BTN **2.5bb** open | 44.8 (26.3 / 0.0 / 18.5) | 48.9 (33.1 / 0.0 / 15.8) | ≈ 8–12 points below vs 2bb | **Drop of 21 points: about 2× the references** (P-2) |
| No ante: RFI UTG / BTN; BB defence vs BTN | 14.4 / 35.3; 44.8 | 14.7 / 39.7; 49.2 | Tighter than BB ante | Right direction |
| Classic 0.125: 8-max / 9-max / 6-max BTN RFI | 41.2 / 42.4 / 40.7 | 48.0 / 48.5 / 46.5 | Rises with dead money (n × ante) | Right direction; 8-max classic ≈ BB ante 1bb, as it must be (same dead money) |
| HU SB RFI (BB ante / none) | 74.0 / 67.1 | 79.2 / 71.0 | Raise-only HU ≈ 75–85 | Lower end, no limp (B-46) |
| Reshove over 2bb at 20 / 25 / 40 / 60bb: BB vs BTN | 20.0 / 18.6 / 14.9 / 0.9 | | Falls to ≈ 0 by 60bb | Monotone |
| Same: SB vs BTN | 29.7 / 29.6 / 16.1 / 2.4 | | | Monotone; high at 20–40 (B-47) |

---

## Findings (prioritized)

### P-1 (major, misleading content): at 40–60bb the BTN folds 87s–54s while it opens K2o / Q7o / J8o, and the B-62 line blames the wrong cause

**Evidence** (`pc-P3b-b62.mts`; shipped grid, 8-max BB ante, open 2, BTN; raise + jam %):

| Stack | Opens facing an all-in | 98s | 87s | 76s | 65s | 54s | K2o | Q7o | J8o |
|---|---|---|---|---|---|---|---|---|---|
| 20bb | 42.5% | 1 | 0 | 0 | 0 | 0 | 19 | 7 | 1 |
| 25bb | 41.5% | 2 | 0 | 0 | 0 | 0 | 6 | 7 | 1 |
| 30bb | 39.6% | 32 | 1 | 0 | 0 | 0 | 57 | 77 | 3 |
| 40bb | 28.0% | 100 | 1 | 0 | 0 | 0 | 99 | 99 | 84 |
| 50bb | 13.6% | 100 | 1 | 0 | 0 | 0 | 99 | 100 | 98 |
| 60bb | **3.3%** | 100 | 2 | 0 | 0 | 0 | 99 | 99 | 98 |

**What the copy says now.** The "Vì sao xấp xỉ?" line reads: "Vì chỉ một người được theo, người open gặp all-in quá thường xuyên … nên các tay đồng chất nối (98s–54s) được open ít hơn Kx / Qx khác chất".
- That is right at 20–25bb. The 42% figure is confirmed: 41.5% on the grid.
- At 40–60bb the reshove share is inside or below the references, yet 87s–54s still fold 98–100%, while K2o, Q7o and J8o open.
- The cause at depth is the realization model: suited gets one flat +4% and there is no connectedness / playability term (my dogfood B-62 analysis; B-49). It is not reshove pressure.
- Published 40–60bb BTN charts open every suited connector down to 54s. This is the most visible error a 40bb student will see, and the copy explains it wrongly.

**Fix:**
1. **Copy now** (same PR, no data change). Replace the line with:
   > "Ở 20–25bb người open gặp all-in (reshove) quá thường xuyên vì chỉ một người được theo (BTN 25bb: ≈ 42% số lần open, so với ≈ 25–32% trong các bảng tham khảo). Ngoài ra mô hình hiện thực hoá equity chưa tính khả năng chơi sau flop của tay đồng chất nối, nên ở mọi stack (kể cả 40–60bb) 87s–54s bị fold trong khi Kx / Qx khác chất yếu được open — ngược với các bảng tham khảo. Sẽ sửa ở B-49 (và B-44 / B-47)."
2. **B-49:** add a per-class playability term (connectedness / suitedness) and fit it against our postflop solver.
3. **Add a band:** BTN 40bb opens ≥ 4 of {98s, 87s, 76s, 65s, 54s} at ≥ 50%. The grid must then be regenerated.

### P-2 (major, model deviation; feeds B-49): BB defence is about twice as sensitive to the open size as the references
**Evidence** (dashboard, BB vs BTN, 8-max-equivalent):

| Stack, ante | vs 2bb | vs 2.2bb | vs 2.5bb | Drop 2 → 2.5 |
|---|---|---|---|---|
| 25bb, BB ante | 65.7 (call 47.1) | 54.7 (36.4) | 44.8 (26.3) | −20.9 |
| 40bb, BB ante | 70.2 (55.1) | 59.5 (44.4) | 48.9 (33.1) | −21.3 |
| 25bb, none | 44.8 | 37.4 | 32.1 | −12.7 |

- **vs UTG at 25bb, BB ante:** 38.8 → 20.6 (−18 points).
- **Pot odds:** the required pot share goes from 18.2% to 23.1%. With γ = 2.3 stretching plus OOP ×0.88, a large block of BB hands (raw equity ≈ 35–40% vs a BTN range) sits exactly on that threshold, so 5 points of price move about 21 points of range.
- **References** show about 8–12 points. The dashboard trend ("≤ vs 2bb + 1 pt") checks only the direction, so it passes.
- **Impact:** the 2.5bb preset (live / Stars) under-defends the BB by about 10 points. This feeds every later node.

**Fix:**
- B-49: calibrate the slope of the BB realization near 20% share. Candidates are the γ stretch per role and the OOP factor for SRP calls.
- Add a magnitude band to the dashboard: BB defence vs BTN 2.5bb ≥ vs 2bb − 14 points, at 25 / 40bb with BB ante. It warns today.

### P-3 (minor; residue of the dogfood P-1): EVs of actions taken 0.5–2% still use stale own-reach-average continuations
**The fix is verified below ε** (`pc-P3b-p1.mts`, `pc-P3b-p1-examples.mts`):
- Opener raise EV with own raise < 0.005: BR − shown = **0.0000** on 5 live solves (including the off-grid 27bb) and 12 grid openers.
- Responder 3-bet EV below ε: ≤ 0.005bb. That is ordering noise of my one-pass check, not a defect.
- The original examples now match best response:

| Hand | Grid | Live | Dogfood BR target |
|---|---|---|---|
| 54s | −0.35 | −0.34 | −0.34 |
| 65s | −0.30 | −0.29 | −0.29 |
| 76s | −0.23 | −0.22 | −0.22 |
| 32o | −0.67 | −0.66 | −0.66 |
| J3o | −0.30 | −0.28 | −0.28 |

- Continuations facing the SB jam are 0% (they were 35%).

**Just above ε the rows are still stale** (`pc-P3b-stale-scan.mts`, all 945 shipped openers, open-raise and 3-bet EVs at the Study nodes):
- 126,966 class rows have the action at ≥ 0.5%.
- EV understated by > 0.05bb: **770**; by > 0.10bb: **181**; max **0.38bb**.
- The sign of the shown "EV vs fold" changes in 334 rows.
- The ★ changes in 227 rows, but **only 1 with a gap > 0.01bb** (0.021bb, a mixed AKs). The decisions are unaffected; the numbers are not.

Examples:

| Spot | Shown | With BR continuations |
|---|---|---|
| `pf-cl0.125-8max-o2.2-s30`, BB vs UTG, AJs 3-bet 0.5% | +1.61 | +1.98 (call +2.20) |
| `pf-bb1-ring-o2.5-s20`, UTG 55 raise 0.5% | −0.45 | −0.14 |
| `pf-bb1-ring-o2-s40`, SB vs BTN, A2s 3-bet 0.5% | +0.33 | +0.55 (jam +0.63) |

Live solves show the same: up to 0.19bb (BB AQs 3-bet 0.9%, 9-max no ante 40bb UTG).

**Fix:** pick either option at the next grid regeneration.
- (a) Display-only: compute the EVs shown at Study nodes with best-response continuations on every later row. Use one extra `evaluate` pass in `result()`, and leave the published strategies as they are. On rows ≥ 50% the gap is ≤ 0.014bb, so this changes nothing real.
- (b) Solver: discount the early uniform iterates in the average (weights t² or delayed averaging). This removes the contamination at the source, also for P-4.
- Regression test: no shown EV of an action taken ≥ 0.5% is more than 0.05bb below its BR-continuation EV.

### P-4 (minor, pedagogy; solver-wide, not a grid regression): 0.5–1% "slivers" of clearly dominated actions
- **Counts** (`pc-P3b-star.mts`): across every Study node of the grid there are 52,549 class-action entries with 0 < f ≤ 1% on an action > 0.05bb below the best. 13,795 of them are > 0.2bb below.
- **Example:** `pf-none-ring-o2.5-s40`, BB vs UTG: AQo call 99.5% (+1.58), all-in **0.5% at −0.37** (1.95bb worse).
- **Example:** UTG 20bb 55: raise 0.5% at −0.45 (fold 99.5%).
- **Live solves have more** (`pc-P3b-live-sliver.mts`): 95 at that node live at 0.002, 23 live at 0.001, 25 on the grid. Rounding to 0.5% therefore mostly removes residue. It only promotes a 0.25–0.5% residue to "0.5%" (and to "1%" in the tooltip, P-7).
- **Impact:** a student reads "the solver jams AQo 0.5% at −0.37bb" as a meaningful mix.

**Fix:**
- Before quantizing (build) and when publishing a live result, set to 0 any action with f < 1% whose EV is > 0.05bb below the row's best, then renormalize.
- Keep the change only if exploitability does not rise; it should fall.
- Or, in the UI only, hide the bar and grey the row as "(dư hội tụ)".

### P-5 (minor): EVs at facing nodes with a tiny opener range are unstable between two equally valid solves (grid vs fresh)
**Evidence** (`pc-P3b-jamev.mts`, AC 7 method: fresh solve at the build target, shown nodes only, actions ≥ 5%):

| Shown nodes, by opener range | Nodes with \|ΔEV vs fold\| > 0.05bb | Max |
|---|---|---|
| vsJam, opener < 1% | 8 of 8 | 0.32bb |
| vsJam, opener 1–3% | 3 of 5 | **0.39bb** |
| vsJam, opener 3–10% | 0 of 3 | 0.036bb |
| vsJam, opener ≥ 10% | 0 of 3 | 0.010bb |
| vsRaise, opener ≥ 10% | 0 of 130 | 0.012bb |

**Cause** (`pc-P3b-jamrange.mts`): 8-max BB ante 40bb SB open-jam 1.22% (44 99%, 22 80.5%, 98s 15%, AJo 9.5% …).
- The fresh solve also keeps 0.05–0.24% residue in about 50 classes (AA 0.09%, AKs 0.15%, 55 0.24% …). The grid rounds that to 0.
- BB 44's call EV is therefore +14.93 on the grid and +14.54 fresh.
- The grid is arguably the cleaner of the two. Still, the shown number moves by 0.4bb with convergence noise.
- The ★ also flips on mixed classes: HU none 20bb BB 64s shows call +0.04 on the grid and −0.07 live; 7-max 20bb SB A9o shows −0.14 vs +0.05.
- §8.8 tests AC 7 only on 4 + 1 keys, none of which has a narrow shown range.

**Fix:**
- On facing nodes whose opener range is < 3% of hands, add a note: "Range của {OPENER} rất hẹp ({x}% tay) — EV ở đây nhạy với làm tròn / hội tụ (±0.4bb); xem tần suất hơn là EV."
- Optionally raise the EV-display threshold above `RARE_NODE`.
- Document this in §8.8 as an AC 7 exclusion with these numbers.

### P-6 (minor, copy honesty): the badge tooltip can be read as "less accurate"
- The tooltip says "… Nhanh hơn, **không chính xác hơn** giải trực tiếp." In Vietnamese, "không chính xác" is the usual phrase for "inaccurate", so many readers will parse this as "faster, less accurate than a live solve". That is the opposite of the intent, and it is false.
- The grid is built at a 0.001 target, and its worst decoded exploitability is 0.00089 bb. The on-demand target is 0.002.
- **Proposed tooltip:** "Giải trước bằng cùng solver và cùng mô hình xấp xỉ (exploitability ≤ 0.002 bb sau khi làm tròn), tần suất làm tròn 0.5%. Nhanh hơn; độ chính xác ngang giải trực tiếp."
- **Other copy checked and OK:**
  - "Dữ liệu tính sẵn" / "Giải trực tiếp" badges;
  - "Đang tải dữ liệu tính sẵn…";
  - footer "exploitability 0.0009 bb / lượt tới BTN (sau làm tròn) · giải trước N vòng lặp";
  - both gridNote messages;
  - off-grid notice (the grid list in it is complete for the settings a user can change; table sizes 2 / 6–9 are all on the grid);
  - "Stack mỗi người: 27 bb (giải trực tiếp)".
- **Polish:**
  - "/ lượt tới BTN" is awkward. "khi fold tới BTN" is clearer (carried over from 1a).
  - The disabled custom-stack button reads "Giải bb" while the input is empty. Use "Giải" or "Giải …bb".

### P-7 (minor, rounding display): the cell tooltip / aria rounds 0.5% steps up, so a row reads "Fold 100%, Raise 1%"
- `Grid` builds the cell text with `Math.round(b.f * 100)`. Grid frequencies are multiples of 0.5%, so every odd unit rounds up: 99.5 → 100, 0.5 → 1, 12.5 → 13.
- `pc-P3b-round.mts`, 139 shown nodes: the tooltip percentages do not sum to 100 in **2,680 / 23,491 rows on the grid (11%)**, vs 509 live.
- The detail table (`pct(…, 1)`) is correct.
- **Fix:** print `+(f * 100).toFixed(1)` when the value is not an integer (the same as the detail table).
- **The rest of rounding is clean** (`BUILD=1 pc-P3b-round.mts 30`, grid vs live at the build target):
  - ★ on a 0%-frequency action: 0 rows on the grid and 0 live.
  - ★ differs in 63 / 23,491 rows. Only 7 have an EV gap > 0.01bb, and all of them are the tiny-range vsJam nodes of P-5.
  - Pure / mixed status (`PF_PURE` 0.9) differs in 12 rows.
  - **Rounding to 0.5% creates no visible pure / mixed artefact and no wrong ★ of its own.**

### P-8 (minor, spec / test coverage)
- **A §5.4 rule is not literally met.** §5.4 says "small 3-bet … for every responder at 25bb+". With a 1bb BB ante, BB vs SB at 25bb has no small 3-bet: 3 × 3bb = 9 > 24 / 3. `tests/p3-preflop.test.ts` samples only k ∈ {0, 3, 5}, so it does not catch this. The dashboard shows BB vs SB 3-bet 0.0.
  - This is a tree rule, not a sanity band, so it is not blocking.
  - Fix: reword §5.4 to "every non-SB opener", or let the BB 3-bet vs SB at ≤ 1/3 stack + 1bb. Decide together with B-44 sizing.
- **`gridBandFailures` covers fewer bands than §5.4.** It runs only 25 / 40bb. §5.4 also bands 15 / 20 / 60bb (AA / KK, BB defence vs BTN at 20 / 60, the 60bb reshove caps). All of these pass on the grid (`pc-P3b-bands.mts`), so add them to `--check`.
- **The jam trend checks the wrong quantity.** The "jam share of the RFI" trend is implemented as the absolute jam %. The share version also passes (my script), so align the code or the wording.

### P-9 (info, known deviations restated with grid numbers, for B-44 / B-47)
- **BB vs BTN at 40bb:** jam 14.9%, small 3-bet 0.1% (B-44 recorded 14.4% / 0.7%). SB vs BTN at 40bb: jam 16.1%.
- **SB vs BTN reshove at 25bb:** 29.6% (references 15–20).
- **UTG at 40–60bb:** 19.1–19.5% (references up to about 19).
- **A deep-stack open-jam range that should be zero is shown** (`pc-P3b-jamrange.mts`):
  - SB at 40bb (BB ante) open-jams 1.22%: 44 99%, 22 80.5%, 98s 15%. That is indifference noise between raise and jam with small pairs, shown as a real "SB jam" node.
  - BTN at 25bb jams 0.81% with 22 100%.
  - Published charts do not open-jam 40bb. Same treatment as P-5, or fold such nodes into "tình huống hiếm" below 2%.

## Verification summary for the tasks
1. **§8.6 validation:**
   - Every band passes at all stacks and no trend is inverted, so the grid is not blocking.
   - Deviations go to B-44 / B-47 / B-49, with numbers: P-1, P-2, P-9.
2. **P-1 fix:**
   - Verified on live solves and on the shipped data (Δ = 0 below ε). The original examples match best response.
   - Rows just above ε (0.5–2%) can still show stale EVs: max 0.38bb, 770 rows > 0.05bb. They do not flip a ★ by more than 0.021bb (P-3).
3. **Canonical keys** (`pc-P3b-canon.mts`, 6 cases through `preflopService`):
   - Sources: 6-max BB ante 30bb o2.2 UTG / CO; 6-max none 60bb o2.5 HJ; 7-max BB ante 20bb UTG; 8-max none 40bb BTN; 6-max BB ante 15bb SB.
   - All served from `ring`.
   - Max |Δfreq| vs a direct n-max solve: 0.0035 (bound 0.005).
   - Max |ΔEV| on shown nodes: 0.010bb.
   - Max |Δequity|: 0.0003.
   - Labels after the remap are correct: `[UTG,HJ,CO,BTN,SB,BB]`, `[UTG,LJ,HJ,CO,BTN,SB,BB]`, `[UTG,UTG+1,LJ,HJ,CO,BTN,SB,BB]`, and the opener in the title is correct. Classic and HU are never canonicalized (checked in the dashboard: classic 6-max differs from BB ante 6-max as it should).
4. **Rounding to 0.5%:** no wrong ★ and no pure / mixed artefact of its own. Only the tooltip text has an issue (P-7).
5. **Copy:**
   - Badge tooltip ambiguity: P-6.
   - B-62 line misattributes the cause at 40–60bb: P-1.
   - Footer, gridNote messages and off-grid notice: correct.

## Ideas
1. **"EV rests on thin data" marker.** Mark any EV whose node reach or own frequency is < 1–2% with "≈" (P-3 / P-5). This is cheap, and it is more honest than showing 2-decimal numbers.
2. **A suited-connector band in the dashboard** (P-1) and an open-size magnitude band (P-2). Then the next realization change (B-49) is checked against them automatically before the grid is regenerated.
3. **Deep-stack "jam" filter:** treat an open-jam node < 2% at ≥ 30bb as "tình huống hiếm", with the copy "SB / BTN gần như không open all-in ở {S}bb; tỉ lệ nhỏ này là trộn gần hoà EV giữa raise và all-in".
4. **A "so sánh open size" view** (2 vs 2.5bb side by side for BB defence). Students ask about this often, and it would have surfaced P-2 visually.
