# T-9 custom drills: tester report

Commit ff2a1f2, served dist, headless Chromium. Signed-out path only: dist has no Supabase env, so the account code is compiled out and was reviewed by reading. Typecheck, unit tests, build and smoke were not rerun (as instructed). No unit tests added (writes limited to `qa/`).

No critical or major bug. No page errors or console errors in any script.

## Findings
| ID | Severity | Finding |
|---|---|---|
| T-1 | medium | "Dùng thiết lập giải hiện tại" moves a drill to a PKO event but leaves its PKO off |
| T-2 | minor | Deleting with blocked storage looks successful; the drill returns on reload |
| T-3 | minor | Random drill: a position that cannot exist at the stage's short table is accepted, then fails at play |
| T-4 | minor | Table size change keeps hidden positions |
| T-5 | minor | Sideways page scroll on phones (360px builder; long unbroken names) |
| T-6 | minor | Summary wording: KO shown only as PKO, Sit & Go shown as "Sit" |
| T-7 | minor | Fewer seats drops the shover and leaves the BB with an error |
| T-8 | minor, by reading | Account delete / list with an expired session show the raw database error |
| T-9 | minor, by reading | Two accounts on one device: a shared drill id can block moving all device drills |

**T-1.** Settings = Satellite, save a spot. Switch the settings to PKO, Sửa, "Dùng thiết lập giải hiện tại". Expected: PKO on, as for a new drill in a PKO event, or a notice. Actual: "PKO (bounty)" unticked, summary "ICM (gần chipEV) · PKO", so the spot would be solved without bounties. The checkbox is visible. `src/components/CustomDrills.tsx`, Builder button: only `settings` (and the stage defaults) are replaced, not `config.pko`.

**T-2.** With `localStorage.setItem` throwing, Xoá, Xoá hẳn: row gone, no alert; after reload it is back. `remove()` ignores the result of `writeLocal` (save handles it correctly). `moveLocal` ignores it too (by reading).

**T-3.** Sit & Go settings (8 players), "Lưu cấu hình hiện tại", stage Bubble, position UTG, Open shove only, save and play. The form shows no error; play gives "Không tạo được tình huống push/fold cho vị trí đã chọn với khoảng stack này…". That bubble is 4-handed, so UTG never exists and changing the stack, as advised, cannot help. `customDrill.ts posErrors` checks `tableSize` only.

**T-4.** Random drill, 9-max, tick UTG+1, change to 6-max: error "Vị trí đã chọn không có ở bàn này" with no box ticked. With UTG+1 and BTN: no error, summary reads "6-max · vị trí UTG+1, BTN". Toggling any position cleans it up.

**T-5.** Without the panel the page fits at 360, 375 and 390px. At 360px the spot builder makes it 371px wide (the long stage / EV model selects); 375 and 390 fit. At 390px a saved 54-character name without spaces gives 418px. At 360px a 60-character one gives 700px after saving and 696px while playing. `overflow-wrap` is set on `.cd-list` and `.cd-shared`, not on the "Đã lưu bài…" message or `.dr-custom`. A 1,400-character invalid hand text also stretches the page (error line).

**T-6.** KO event: summary "ICM + PKO · 1,000 người", KO missing, because `model.endsWith(event)` matches "PKO" with "KO" (`drillSummary`). Sit & Go: "· Sit · 8 người" (`summarize` takes the first word of the label; also used outside this feature).

**T-7.** 6 seats, hero BB, UTG shoves, change to 5 seats: "Trước bạn" becomes the disabled fold option, with the error "BB không có lượt open shove: chọn người shove trước bạn". Choosing the BB by radio picks the SB automatically; `resizeSpot` does not.

**T-8.** `db.ts deleteCustomDrill` / `listCustomDrills` rethrow the raw error; only `saveCustomDrills` maps to `SessionExpiredError`.

**T-9.** Edit a device drill, sign in as A with the form open, save: A's row and the device copy share an id. If the copy is not moved and B signs in and presses "Chuyển vào tài khoản", the upsert hits A's row, RLS rejects the whole batch, and the message says the session expired. Rare.

Small notes: clearing a stack shows 0, then typing 7.5 shows "07.5" (value correct). Sit & Go with 8 players still offers 9 seats, which gives an error. A bounty of 5000 is refused with "phải là số lớn hơn 0". A link whose `=` was encoded as `%3D` opens the app with no message. An ended custom session replayed from history uses the tab's current settings, not the drill's (the report text says payouts follow the current settings).

## Verified as working
| Check | Result |
|---|---|
| 7,644 spots at 10bb (7 events x 7 stages x 2–9 seats x every hero / shover): each is valid or gives a reason; valid ones survive the link round trip | pass |
| Refusals in that matrix: only satellite stages where everyone has a seat, and Sit & Go with 9 seats for 8 players | expected |
| Builder: blank / 0 / negative / too deep stacks, players left, average stack, bounties, hands, blank name block saving with a reason | pass |
| Hero change with a shover set; bounties per seat kept when PKO is switched off and on | pass |
| Played spots in freezeout, PKO, KO, satellite, Sit & Go, including HU, 9-seat final table, BB against BTN on the bubble | pass |
| Random drill, BTN + SB, 22-55 / A2s-A5s / KJo: 25 hands, none outside the filters | pass |
| Position + node filters on satellite, PKO, Sit & Go: 4 hands per playable case, all correct | pass |
| Hand filter with RNG mode; cancel then Thử lại stays in the custom drill | pass |
| Level state unchanged by 25 custom answers; the normal drill then resumes at 3/30 | pass |
| Own session, report, "Drill lại" both while running and after Thoát bài | pass |
| Edit, cancel edit, duplicate names, delete with confirm; editing or deleting the running drill does not disturb it | pass |
| Open form survives a tab switch and an incoming link | pass |
| 14 damaged, hostile or newer-version links: clear message, no crash. HTML in a name is shown as text; the hash leaves the address bar | pass |
| Link opened in an open tab on Ranges and Equity: switches to Trainer and shows the drill | pass |
| Two browser tabs saving: nothing lost (the other tab's list refreshes on its next change) | pass |
| Save with blocked storage shows an error and keeps the form; damaged stored list opens empty | pass |

"Lưu và chơi" can end in "Tình huống này không có quyết định thật" (seen with 9 seats at 15bb, BTN bounty 3x, others 7x). The message is clear, but the form gives no warning beforehand.

Not covered: signed-in saving, moving and deleting in a browser; "Bàn của tôi" drills with stacks filled in (only the missing-stacks error); re-entry and rebuy played in the browser; the timebank.

Scripts: `qa/scripts/t9/tester-*.cjs`, `tester-matrix.mts` (run the matrix first: `npx vite-node qa/scripts/t9/tester-matrix.mts /tmp/t9-settings.json`).
