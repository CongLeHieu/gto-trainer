# UX critic: B-75 "Nước Chuẩn" lacquer-inlay look (PR 46)

Branch `claude/project-thread-wsl28v`, worktree `/home/user/wt-brand`, production build on http://localhost:4175/.
Screenshots are in `qa/reports/B-75/ux/` (`d-` = 1280x800, `m-` = 390x844 mobile/touch, `z-` = 3x zoom crops). The capture scripts are in `qa/scripts/ux-b75/`.

What I covered: all 6 tabs at both widths, a running drill and the answered state, the settings drawer, the glossary dialog, the solved Push/Fold, the Preflop study, the computed Equity, and keyboard focus on the nav and the primary button. There was no horizontal scroll at 390px (scrollWidth 390) and no console errors.
What I could not test: the **sign-in popover**, because this preview build has no Supabase env, so the header shows "Local mode". The favicon at 16px did not render in my harness, so I did not verify it.

Contrast figures (WCAG, computed from the tokens):

| pair | ratio | verdict |
|---|---|---|
| --on-fill text / eggshell fill | 14.5 | pass |
| --on-fill text / crackle line | 7.9 | pass (text over crackle is legible) |
| --muted / --panel, --bg, --cell | 6.3 / 6.8 / 5.7 | pass |
| --link #5aa6e6 / panel | 6.6 | pass, but the hue clashes (D-6) |
| --border-input / --bg | 4.1 | pass (1.4.11) |
| disabled button (opacity .5) | ~4.5 | ok (exempt anyway) |
| focus ring #fff / --bg | 18.7 | pass, but clipped in nav (D-5) |
| **ICM hero row --accent vs --text** | **1.04** | hero cue gone (D-2) |
| secondary button fill / panel | 1.11 (border 1.29) | fails 1.4.11 (pre-existing, D-9) |
| lacquer rule #6E2A1C / --bg | 1.79 | decorative, but effectively invisible (D-3) |
| equity bar track / panel | 1.11 | track invisible (D-7) |

No blockers. Nothing breaks, overflows or fails text contrast. There are five majors. Two of them are about the look itself, which the user explicitly cares about.

---

## Major

### D-1 (major): "Selected" and "do this" look the same. Every active toggle is a crackled eggshell button, exactly like the primary action
Screenshots: `d-05-PushFold.png` (three identical eggshell blocks: nav "Push/Fold", sub-tab "Nhiều người", and the real action "Giải"); `d-17-preflop.png` (four eggshell blocks: "Study", "Preflop 15–60bb", stack "25", filter "Tất cả", and none of them is an action); `d-13-drill.png` ("Chia lại" looks like the most important button while the real decision buttons are Shove/Fold).
Cause: `src/styles.css:60-62`. `button.active` and `button.primary` share the background, crackle, border and on-fill text. The old blue accent had the same problem, but a flat blue chip at least looked like a "selected" state. A textured, light, raised eggshell block reads as "press me".
Fix: keep the inlaid eggshell **fill** for `button.primary` only. Make "selected" an inlay *line* set into lacquer. This also adds more inlay to the look (see D-3):
```css
/* styles.css: replace lines 60-61 */
button.primary { background-image: var(--inlay-crackle); }
button.active { background: var(--bg); border-color: var(--brand); color: var(--brand); font-weight: 600;
  box-shadow: inset 0 -3px 0 var(--lacquer); }
/* Nav: the current tab sits on a short inlaid strip, like the header band */
header nav button { position: relative; }
header nav button.active { background: transparent; border-color: transparent; box-shadow: none; }
header nav button.active::after { content: ''; position: absolute; left: 8px; right: 8px; bottom: 1px; height: 4px;
  background: var(--inlay-band) repeat-x; background-size: auto 4px; }
```
Also, while a drill is running (`DrillTab.tsx:299`), "Chia lại" / "Áp dụng & chia lại" should drop `primary` (use a plain button). "Bắt đầu drill" keeps it before the run starts. Then the only filled buttons during play are Shove/Call (action colours) and "Tiếp".
Smoke and tests: check `qa/scripts/smoke.cjs` and `tests/ux1.test.ts` for assertions on `.active` background colour.

### D-2 (major): The accent no longer marks the hero. In the ICM tables the hero row is now the same colour as normal text
Screenshot: `d-06-ICM.png`. Row 1 (hero) differs only by being bold.
Cause: `src/styles.css:115` `.icm-table tr.hero td, .bf-matrix tr.hero th { color: var(--accent) }`. Eggshell #EDE3CC against text #EFE7D6 is 1.04:1. The bubble-factor matrix hero header has the same problem.
Fix: mark the hero with a lacquer-red tint and an inlay edge instead of a text colour:
```css
.icm-table tr.hero td { background: rgba(110, 42, 28, .32); font-weight: 600; }   /* text on it ≈ 12:1 */
.icm-table tr.hero td:first-child { box-shadow: inset 3px 0 0 var(--brand); }
.bf-matrix tr.hero th { background: rgba(110, 42, 28, .32); color: var(--text); font-weight: 600; }
```
Related (minor): `.dr-seat.dr-hero` (`styles.css:165`) is now an eggshell ring. That is close to the white `.cell.hl` hand outline and the white focus ring, so three nearly identical light rings mean three different things (`d-14-drill-answer.png`). Add the same lacquer tint to the hero seat: `.dr-seat.dr-hero { background: rgba(110,42,28,.32); }`.

### D-3 (major, identity): It reads as "dark-brown UI with beige cracked buttons", not yet as sơn mài khảm vỏ trứng
Screenshots: `z-brand.png`, `z-primary.png`, `d-01-trainer.png`.
What works: the Phudu wordmark with its offset shadow really does recall old Saigon shop-sign lettering. The logo chip (eggshell mosaic rim, gold-leaf centre) is distinctive. The warm black chrome is a good base and looks nothing like the usual "AI dashboard".
What doesn't:
1. **The crackle is wrong for khảm vỏ trứng.** Real eggshell inlay is many *small* shell fragments set in lacquer. The gaps are *dark lacquer*, fairly wide and uneven, and the shell pieces vary in tone (bright white, ivory, toasted where the shell was scorched). The current `--inlay-crackle` is a sparse Voronoi of thin grey hairlines (#17110E at .28 opacity, so the lines are #B1A897) over flat beige, with cells about 15–25px. That is roughly the size of the text, so the lines run through the glyphs. It reads like a cracked tile, a map, or crazed glaze (men rạn, which is ceramic and a different craft).
   Fix in `styles.css:8`: scale the pattern down and darken the gaps. Add `background-size: 48px 48px` on the fill (`button.primary { background-size: 48px; }`), and in the SVG use `stroke-opacity='.6'` and `stroke-width='1.3'`. Add a second, offset layer of 3–4 fragment polygons tinted toasted shell (`fill='%23C9B48A' fill-opacity='.35'`) so the surface has tonal variation, as real inlay does. With a darker gap the text contrast stays ≥ 7:1 (on-fill 0f1419 vs a 60% gap ≈ #6B5F52 is still distinct, and glyph strokes are thicker than gaps). If the lines still cross letters, add `background-position: 0 0, center` and keep a clear band behind the label with `mask`/a `::before` layer. Even simpler: put the crackle only on the **left and right thirds** with a `linear-gradient` mask.
2. **The header band reads as a barcode or zipper**, not inlay (`z-brand.png`). It is 6px tall with near-uniform rectangles, and the 72px tile repeats visibly. The lacquer-red rule under it is 1.79:1 on --bg, so the "set into son" effect is lost.
   Fix in `styles.css:26,29`: make the band look set *into a red lacquer strip*, and break the repeat with two offset layers:
   ```css
   header { border-bottom: 0; }
   header::after { height: 10px; bottom: -6px; border-radius: 2px;
     background: var(--inlay-band) 0 2px / 72px 6px repeat-x, var(--inlay-band) 31px 2px / 103px 6px repeat-x, var(--lacquer);
     opacity: .95; }
   ```
   (The second layer at a non-multiple width hides the period. The lacquer behind the gaps turns them red-brown, which is how real inlay looks.)
3. **The panels are flat.** Lacquer's signature is depth: many polished layers with a soft glow where light hits. The `.panel` sheen (`styles.css:76`, 4.5% white) is invisible in every screenshot. Fix:
   ```css
   .panel { background:
       radial-gradient(140% 90% at 0% 0%, rgba(110, 42, 28, .14), transparent 55%),
       linear-gradient(170deg, rgba(255, 236, 210, .06), rgba(255, 236, 210, 0) 35%), var(--panel);
     box-shadow: inset 0 1px 0 rgba(237, 227, 204, .09), inset 0 -1px 0 rgba(0, 0, 0, .35); }
   ```
4. **Son (lacquer red) barely appears** outside the logo and the invisible rule. Use it as the structural colour: the intro note edge (`styles.css:226`, now eggshell, which competes with the primary) → `border-left-color: var(--lacquer)` plus a 4px inlay tick. Also use it for the `button.active` bottom edge (D-1) and the hero tint (D-2). That gives the recognised black/red/eggshell triad of Vietnamese lacquer without touching the action colours.

### D-4 (major): Phudu is caps-only, so it changes poker meaning in the h2 headings: "20bb" becomes "20BB"
Screenshots: `d-01-trainer.png` "DRILL GIẢI ĐẤU — PUSH/FOLD ≤ 20BB", `d-02-Study.png` "STUDY — PUSH/FOLD ≤ 20BB", `d-17-preflop.png` "STUDY — PREFLOP 15–60BB".
"BB" is the big-blind *seat*. "≤ 20BB" reads as "up to the BB" or "20 big blinds?". The rest of the UI consistently writes the unit as "bb". The all-caps 19px h2 is also heavier than the 23px brand, which flattens the hierarchy.
Files: `src/components/DrillTab.tsx:296`, `src/components/StudyTab.tsx:107`, `src/components/PreflopStudy.tsx:108` (the h2 rule is `styles.css:56`).
Fix: put the sign lettering on the *title* only and set the qualifier in the text face:
```tsx
<h2>Drill giải đấu <span className="h2-sub">push/fold ≤ 20bb</span></h2>
<h2>Study <span className="h2-sub">push/fold ≤ 20bb</span></h2>
<h2>Study <span className="h2-sub">preflop 15–60bb</span></h2>
```
```css
.h2-sub { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; font-size: 15px; font-weight: 600;
  letter-spacing: 0; color: var(--muted); margin-left: 6px; }
```
Related (minor, D-10): only Trainer, Study, the drawer ("THIẾT LẬP GIẢI ĐẤU") and the glossary ("THUẬT NGỮ") have an h2. Ranges, Equity, Push/Fold and ICM have none, so the sign lettering shows up on half the app. Either add a short Phudu title to each tab ("RANGES", "EQUITY", "PUSH/FOLD", "ICM") or keep Phudu for the brand, drawer and dialog titles only.

### D-5 (major, a11y, pre-existing but worse now): The nav clips the keyboard focus ring. On the active eggshell tab it is almost invisible
Screenshots: `z-focus-active-tab.png` (focused "Trainer": only a 2px sliver on the right), `z-focus-inactive-tab.png` (left and right brackets only, top and bottom cut off).
Cause: `header nav { overflow-x: auto }` (`styles.css:33`) clips the `outline-offset: 2px` ring. On the first tab the left side is clipped too, and the white ring is 1.28:1 against an eggshell fill, so what's left blends into the button edge. Fails WCAG 2.4.7 / 2.4.11 in practice.
Fix:
```css
header nav { padding: 4px; margin: -4px; }                 /* room for the ring inside the scroller */
@media (max-width: 900px) { header nav { padding: 4px var(--nav-fade) 4px 4px; } }
```
(D-1 already removes the eggshell fill from active tabs. Without D-1, add `button.active:focus-visible, button.primary:focus-visible { box-shadow: 0 0 0 2px var(--bg), 0 0 0 4px var(--focus); outline: none; }`.)

### D-6 (major, palette): Cool-blue leftovers clash with the warm lacquer palette
Screenshots: `d-01` ("Tắt chế độ người mới", "Chơi tay đầu tiên"), `d-02` (blue range slider, blue radio/checkbox, blue hand links in "Tay sát ngưỡng"), `d-06` (blue hero radios), `d-17` (blue-grey "Dữ liệu tính sẵn" chip, blue "Thiết lập giải" link), `m-15-drawer.png` (blue "×" and "Mặc định…").
Causes:
- `--link: #5aa6e6` (`styles.css:13`) is used for every `button.link`.
- No `accent-color`, so native range, checkbox and radio controls use Chrome's default blue.
- `.pf-source` chip is hard-coded cool slate (`src/components/preflop.css:5`: `#26303b` / `#c4cfda` / `#6d7c8c`).
- The deprecated alias `--call: #3e8ed0` (`styles.css:15`) is still defined; make sure nothing new uses it.
Fix:
```css
:root { --link: #E8D9B5; accent-color: #D9C9A3; }          /* warm shell tone, 11:1 on panel */
button.link, a { text-decoration: underline; text-decoration-color: rgba(237, 227, 204, .4); text-underline-offset: 3px; }
```
```css
/* preflop.css:5 */
.pf-source { background: var(--cell); color: var(--muted); border: 1px solid var(--border-input); }
```
(Links get an underline so they don't depend on hue alone. Don't use gold or orange for links, because they would collide with `--act-raise` #E69F00 and `--warn`.)
I deliberately left `--act-fold` #2b3642 alone. It is the one cool tone in the grids and does stand out against the warm chrome (`d-02`, `d-17`), but it is a data colour shared with the charts, and warming it would push it toward `--cell`. Keep it.

---

## Minor

### D-7 (minor): Eggshell in data bars, and the equity track is invisible
`d-19-equity-done.png`: the equity bar (`styles.css:74-75`) is a thin eggshell line on a track that is 1.11:1 against the panel, so it reads as a stray underline, not a 0–100% meter. Fix: `.eq-track { height: 4px; background: var(--border); border-radius: 2px; } .eq-bar { border-radius: 2px; }`.
The drill timer fill (`styles.css:188`) in eggshell is fine. It turns `--bad` when low, which is the right semantic.

### D-8 (minor): Crackle on very small buttons is just noise
Brush "100%" (`d-03`), stack "25" (`d-17`), filter "Tất cả": at about 40x30px, a 96px crackle tile shows 2–3 random lines. D-1 removes this. If it is kept, set `background-size: 40px` on small buttons.

### D-9 (minor, pre-existing): Secondary buttons barely show against panels
Button fill `--cell` vs `--panel` is 1.11:1 and the border `--border` is 1.29:1, which fails 1.4.11 for the component boundary. In `d-01` "Báo cáo phiên" / "Phiên mới" (disabled) and "Đã hiểu" look like flat chips. Fix: `button { border-color: #7A6352; }` (3.07:1 on panel, 3.33:1 on bg), keeping `--border` for panels and tables.

### D-10 (minor): Phudu appears on only some tabs (see D-4).

### D-11 (minor): Phone header, the settings chip truncates to "⚙ GGPo…"
`m-10-header.png`. The wordmark and logo take width and the chip no longer says anything useful. Fix at `max-width: 560px`: `.brand-logo { width: 22px; height: 22px; } header h1.brand { gap: 6px; font-size: 17px; }`. Better still, let `.hdr-tools .settings-btn` show only "⚙" plus a short format ("⚙ 8-max PKO") on phones (TournamentSettingsDrawer's chip label).

### D-12 (minor): The wordmark's lacquer shadow is nearly invisible
`text-shadow: 1.5px 1.5px 0 var(--lacquer)` (`styles.css:31`) is 1.79:1 against --bg. The painted-sign effect only shows at 3x zoom (`z-brand.png`). Use a brighter son for the shadow: `text-shadow: 2px 2px 0 #A8442B` (3.1:1 on bg). Keep `--lacquer` for fills.

### D-13 (minor): Intro note edge in eggshell
`styles.css:226`. The beginner intro's left edge is the same eggshell as the primary button, so it competes for attention on every tab. Use `var(--lacquer)` (see D-3.4).

### D-14 (not tested): Sign-in popover and favicon
The popover can't be reached in a Local-mode build. Re-check it in the Vercel preview: input border `--border-input` on `--panel`, and the "Đăng nhập" submit, which is a plain button and should probably be `primary`. The favicon wasn't rendered here. At 16px the 12-fragment rim will blur into a grey ring, so consider a 16px variant with 6 larger fragments and no check mark.

---

## Top 5 design improvements
1. **Separate "selected" from "act"** (D-1). The eggshell crackle fill is only for primary actions. Selected tabs and toggles become an inlaid eggshell line set into lacquer.
2. **Make the inlay look real** (D-3). Use smaller fragments, dark lacquer gaps, varied shell tones, a header band set into a visible son-red strip, and panels with layered lacquer depth. Use son as the structural colour.
3. **Restore the hero cue** with a lacquer-red tint and an inlay edge (ICM rows, bubble-factor matrix, drill hero seat) (D-2).
4. **Keep Phudu out of units**. Put the sign lettering on short titles and the "≤ 20bb" qualifier in the text face, and apply it on every tab or only on brand, drawer and dialog (D-4, D-10).
5. **Finish the palette migration**: warm underlined links, `accent-color` for native controls, a warm `.pf-source` chip, and unclipped focus rings in the nav (D-6, D-5).

---

## Fix status (orchestrator, 2026-12-22)
The critic's run was cut off by a rate limit after writing the findings above, so its closing summary is missing. These fixes were applied on the branch:
- D-1: `button.primary` keeps the inlaid eggshell fill. The crackle is now in `::before`, masked off the label's middle. `button.active` is lacquer with an eggshell edge and a son underline, and the active nav tab sits on an inlaid strip. "Chia lại" keeps `primary` (`DrillTab.tsx` is not touched in this PR).
- D-2: the ICM / BF hero row gets a son tint and an eggshell edge, and the drill hero seat a son tint.
- D-3: a finer crackle (64px tile, darker gaps, toasted-shell fragments). The header band is set into a lacquer strip with two offset layers. Panels get a lacquer depth gradient, and the intro edge is now son.
- D-4 / D-10: Phudu is used for the brand only, so h2 is back to the text face ("20bb" stays lower case).
- D-5: the nav has padding so the focus ring is no longer clipped.
- D-6: `--link` is warm shell with an underline, `accent-color` is warm, and `.pf-source` uses tokens.
- D-7: the equity track is visible. D-9: the secondary button border is #7A6352. D-11: smaller brand on phones. D-12: a brighter son shadow on the wordmark.
- D-8 is fixed by D-1. The sign-in popover is still not audited (no Supabase env in preview).
