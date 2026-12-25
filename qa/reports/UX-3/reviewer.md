# UX-3 review (reviewer)

Scope: `origin/main` ... working tree. Repros: `node qa/scripts/ux3-reviewer.cjs <distDir> [letters]` (no server needed; E, G, H need a build with the fake Supabase env named in its header). Suggested fixes are not tested.

## R-1 (major, CONFIRMED: A, B, H) Back does nothing, or re-opens a link, after a hash change
`src/components/places.ts:63`, `src/components/sharedDrill.ts:19-20`

An entry made by a hash change has state `null`. popstate ignores it, so it never gets a place. Three failures:
- **Drill link opened in an open tab:** `take()` sets the store before it cleans the URL. App's `go('pushfold')` therefore runs first, and its `pushState` leaves the old `#bai=` entry behind. Back re-opens the link and stays on push/fold; a second Back is needed to leave.
- **Link opened while already on push/fold, then "Soi hand", then Back:** the page stays on "Soi hand". A reload there lands on "Hôm nay".
- **After every magic-link sign-in** (auth-js sets `location.hash = ''`): the same dead Back. The next Back puts `#access_token=...` in the address bar. auth-js always left that entry, but in-app Back now leads to it.

Fix:
- In `take()`, read the hash, call `replaceState`, then `sharedDrill.set`.
- In popstate, when there is no place, stamp the entry: `history.replaceState(withPlace(placeStore.get().place), '')`.
- When popstate lands on a URL with `access_token` in its hash after startup, replace the URL with path + search.

## R-2 (major, CONFIRMED: F) The bottom bar covers bot-game buttons on short phones
`src/components/playBot.css:42`, `src/styles.css:76`

`.pb-do` is `position: sticky; bottom: 0`, under the new fixed 57px bar. When the actions wrap to two lines, the second line is behind the bar:
- 390x664: "All-in 39bb" is at y 608-648, the bar starts at 607.
- 360x640: "All-in 40bb" is at y 584-624, the bar starts at 583.

A tap there hits the navigation and leaves the hand. 390x844 was fine in the spot tried (one line of actions).

Fix: under 560px, `.pb-do { bottom: calc(57px + env(safe-area-inset-bottom)) }`, best as a shared `--nav-h` variable. `play-bot.cjs` compares with the viewport height; it should compare with the top of the bar, and include a 664px height.

## R-3 (major, CONFIRMED: G) The page scrolls sideways from 761px to about 845px
`src/styles.css:41, 71-73`

The header no longer wraps below 900px, and `.main-nav` is `flex: none`. With Supabase configured the page is 833px wide signed out and 848px signed in, at both 761 and 800px. On a 768px tablet the logout link ends at x=842, off screen.

Fix: raise the bottom-bar breakpoint from 760 to about 860px (both media queries), or wrap the header between 761 and 900px.

## R-4 (major, CONFIRMED: C) Equity grid: Shift + arrows unselects hands; the press state goes stale
`src/components/EquityTab.tsx`, `RangePicker`

`weight` is cleared on every keyup, including the arrow's while Shift is held. The next arrow calls `paint(from)` on a hand just added and removes it. AA then Shift + 4 separate arrow presses gives `AA, AQs`, not `AA, AKs, AQs, AJs, ATs`.

Also:
- Space clicks after its keyup, so `weight` stays set. Space on AA, then a mouse click on the selected KK, does not remove KK.
- A click with no mouse or key event (assistive technology) can add a hand but not remove it again: two such clicks on QQ leave QQ.

Fix: clear at the start of a press, not the end. Use window capture listeners: `mousedown` always; `keydown` when `!e.repeat && (e.key === 'Shift' || !e.shiftKey)`. For clicks without a press, also clear in a `setTimeout(0)` after a paint that no pointer or key press started.

## R-5 (minor, CONFIRMED: E) Signed-in players land on the signed-out plan while the session restores
`src/components/TrainingPlan.tsx:59-61`, `src/App.tsx`

"Hôm nay" is now the landing page, and `user` is null until the account chunk loads. With that chunk delayed 2.5s, a signed-in player saw "Bạn muốn làm gì?" and the anonymous plan. A step started then lost its plan bar when the session arrived.

Fix: in TrainingPlan, while `authLoadState` startup is `'restoring'`, show the existing "Đang tải lịch sử luyện tập…" line and do not call `load('')`.

## R-6 (minor, CONFIRMED: D) A plan step pulls the player back after they moved on
`src/components/planRun.ts` (each `go()` after an `await`)

Press "Bắt đầu", then "Tra cứu" while the drill chunk loads: the app jumps to push/fold when it arrives. The old `setView` changed only the Trainer's own view, so other tabs were safe.

Fix: after the await, also stop when `placeStore.get().place !== 'plan'`, and return false so `closeBar()` runs.

## R-7 (minor, PLAUSIBLE: read in code, not run) The typed buy-in price is lost
`src/components/IcmTab.tsx:61`

`formFrom` sets `buyIn: ''`, so any change in Thiết lập giải, or "Lấy lại từ thiết lập giải", clears the price, which is not a tournament setting.

Fix: `setForm((f) => ({ ...formFrom(settings), buyIn: f.buyIn }))` in both places.

## Checked, no finding
- Security: the diff adds no innerHTML. Places go to history state and localStorage only, and stored values are checked against the view list. R-1 covers the token URL.
- `chipChop` and its use: shown only when everyone left is at the table and the result matches the inputs.
- StrictMode: the doubled effects call `go()` with the place already open, which does nothing.
- TrainerTab: `LazySlot` is covered by the keyed ErrorBoundary; hover preload moved to SectionNav.
- `.panel` and `:where(fieldset)` rules: no harmful override found by reading. The three-rule block at `styles.css:250-252` duplicates 181-183; delete one.
- Not tested: popstate during a running timebank or tournament run.
