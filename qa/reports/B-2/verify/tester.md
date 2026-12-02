# B-2 final verification (tester), branch feat/B-2-icm @ 0aa4d9c

**READY TO MERGE: yes. No blockers.**

I did not change src/ and did not commit anything. The tree was clean before I started. The only new files are the two scripts listed at the end and this report.

## Summary

| Check | Result |
|---|---|
| `npx tsc -p .` | pass |
| `npm test` | pass: 248/248, 11 files |
| `npm run build` | pass. IcmTab chunk 16.02 KB (6.42 KB gzip), main bundle 60.89 KB gzip |
| `qa/scripts/smoke.cjs` on :4173 | pass: 75/75 |
| `qa/scripts/b2-tester.cjs` on :4173 | pass: 74/74 (this includes mobile 390px on every tab) |
| `qa/scripts/b1-tester.cjs` on :4173 | pass: 60/60 |
| New `qa/scripts/b2-verify.cjs` on :4173 | pass: 34/34 |
| Console errors or page errors (desktop and mobile) | none |

## Findings re-checked in the browser

| Finding | Verified behaviour | Result |
|---|---|---|
| R-1 / P-1 field groups | **Default "Phân bố thực tế":** 3 labelled rows (ngắn ×148 / vừa ×221 / lớn ×123). Their counts add up to players left minus seats (500 − 8).<br>**"Đều nhau":** 1 row plus the warning.<br>**"Tự nhập":** 3 group inputs, prefilled, compute with no errors.<br>**A 4bb seat:** $EV is higher with the realistic field than with the average field (0.022% vs 0.021%). | fixed |
| P-2 PKO cash vs head | **GG PKO:** a 1× bounty gives 0.25 cash now + 0.25 on your head; 2× gives 0.50 + 0.50.<br>**WPT KO:** only the cash column, with 1× = 0.50 all cash.<br>**Stars freezeout:** no bounty columns. | fixed |
| R-3 players-left cap | 1001 with 1000 entries gives the error "tối đa 1.000 (số entry của giải)" and no matrix. 1000 computes.<br>After switching settings to 10,000 entries, the cap follows: 10001 is an error and 10000 computes (labelled "xấp xỉ"). | fixed |
| T-1 / R-4 huge stacks | **Two seats at 1e308** (the real overflow case): no NaN or Infinity, seats 1 and 2 both get 11.776%, no errors. | fixed |
| T-2 tiny stacks | **Two seats at 1e-320:** results shown, no NaN, no errors. | fixed |
| P-4 BF display | **Satellite bubble prefill** (101 left, 100 seats): cells show "> 100".<br>**Seats 100/100 plus a third seat of 10 / 1e-4 / 1e-8 bb:** the cell shows "∞". The tooltip has the exact BF (e.g. "BF 1542653.52", or "BF ∞") and "đã gần như chắc vé / chắc thưởng".<br>No raw huge numbers appear in any cell. | fixed |
| Unit toggle display-only | Switching bb to chips: no "Đang tính" (checked with a MutationObserver) and identical $EV.<br>1000bb is shown as 1000000.<br>A 12345678 typed in chips survives a chips → bb → chips round trip exactly.<br>Changing 1bb changes $EV only for stacks typed in chips.<br>With "1bb" empty, the switch to bb is refused and the error is shown (b2-tester). | fixed |
| T-3 focus after delete (mouse and keyboard) | Deleting a middle seat moves focus to the × of the row that moved up ("Xoá ghế 2").<br>Deleting the last seat moves focus to the previous row's ×.<br>Deleting down to 2 seats moves focus to "+ Ghế".<br>A tap on mobile keeps focus on a control. | fixed |
| T-4 touch targets | At 390px (pointer coarse): the radio is 32×32 and the × is 40×40. No ICM panel control is under 24px.<br>No page horizontal overflow on ICM or the other tabs. | fixed |
| Edits kept across tab switches | Unit, 1bb, players left, field mode, hero, stack, seat count and $EV were all identical after going through every tab and back. | fixed |
| P-3 tooltip dead money; P-7 wording; F-3 latest-only (rapid edits); R-5; R-6; F-1/F-2/F-4/F-5; P-5; P-6 | Covered by b2-tester (tooltip regex, rapid edits) and by unit tests in `tests/b2-fixes.test.ts`. All pass. | fixed |

## Observations (not blockers)

**O-1 (info): "—" cells at absurd stack sizes.** With two seats at 1e308 bb and the other seats at 25bb, 42 of the 56 off-diagonal BF cells show "—" with the tooltip "Ghế 1 vs ghế 3: không đổi $EV".
- **Cause:** the 25bb seats hold about 1e-307 of the chips, which is below double precision relative to the giants. These cells mean the BF is undefined (NaN), not a crash or an overflow.
- **Range:** there are no "—" cells at 1e6, 1e9, 1e12 or 1e15. Only an extreme input reaches this.
- **Status:** the T-1 goal (no NaN or Infinity in $EV, the pool conserved) is met.

**O-2 (info): edits are lost on a page reload.** The edit cache lives in memory only, so a reload returns to the prefill. This is as designed; tab switches keep the edits.

**O-3 (info): field rows blank while computing.** During "Đang tính…" the result cells and the field-group rows are briefly blank, for example right after a delete on mobile. They fill in once the compute finishes.

**Known limit (from fixer.md):** very large bubbles fall back to one average-stack group. On 10k/1501 this understates the short stack by about 7%. The UI labels it "xấp xỉ: sân gộp về 1 nhóm stack TB: stack ngắn bị đánh giá thấp" (seen at 10000 left).

## Scripts added (qa/ only, not committed)
- `qa/scripts/b2-verify.cjs`: 34 browser checks covering the findings above. Usage: `node qa/scripts/b2-verify.cjs [baseUrl]`. Exits 1 on any failure.
- `qa/scripts/b2-verify-extra.cjs`: a probe that sweeps huge stacks for "—" cells and checks how the satellite-bubble cell moves to "∞".

No new unit tests were needed: every finding already has a regression test, and all of them pass.
