# UX critic — B-44a (Preflop Study batch-2 nodes)

Build: local `npm run build` of branch claude/project-thread-plq5ll (9768d9b), served on :4175. Screenshots in `qa/reports/B-44a/ux/` (script `shoot.cjs`): every node × {25, 60}bb × {1280x800 `d-`, 375x812 `m-`}, plus detail panel, controls and radio focus. No console errors, no horizontal scroll at 375px for any node.

## Findings

### U-1 (High) Dimmed "unreached" cells are illegible and show action colours that read as advice
Screens: `d-60-gap-5-bet-shove.png`, `d-60-gap-3-bet.png`, `m-60-vs3bet-dimcell-detail.png`.
`.pf-cell.st-dim { opacity: .22 }` (src/components/preflop.css:13) gives label contrast ≈ 1.8:1 (computed: #EFE7D6 text over #2C221C cell, both at .22 over #211915 panel). On 375px the label is 7px (`clamp(7px, 1.4vw, 11px)`, preflop.css:10), so it disappears. Meanwhile unreached cells still render their best-response bars (99/88/77 show faint green "call" at vs 5-bet shove), so a user sees a ghost "call" on hands that never get there. The same `st-dim` is also used for the hand filter (PreflopStudy.tsx:339 `dim={!inFilter[h] || c.away}`), so "not in filter" and "never reaches this node" look identical. The selected-cell outline is also dimmed with the cell, because opacity applies to it too.
Fix: give unreached cells a separate class and treatment: keep the label readable, hide the bars, and add a hatch.
```css
.pf-cell.pf-away .pf-bars { display: none; }
.pf-cell.pf-away { background: repeating-linear-gradient(135deg, var(--cell) 0 4px, #241b16 4px 8px); }
.pf-cell.pf-away .pf-hand { color: var(--muted); text-shadow: none; }   /* muted on cell ≈ 5:1 */
.pf-cell.st-dim { opacity: .35; }                                          /* filter-only dim */
.pf-cell.hl { opacity: 1; }                                                /* selected cell always full strength */
```
In Grid, pass `away` separately: `className={'cell pf-cell' + (away ? ' pf-away' : '') + (!inFilter ? ' st-dim' : '') ...}`.

### U-2 (High) The "Không đến được" state has no legend entry
Screens: `d-60-gap-3-bet.png` (72 dimmed cells), `d-60-gap-5-bet-shove.png` (147 dimmed cells).
The legend (PreflopStudy.tsx:318-326) lists only actions plus "rê chuột / chạm để xem chi tiết". Half the grid is greyed with no explanation until you click a cell. Fix: when `r.reach` is set, add a legend item with the same hatch swatch: `<span className="pf-legend-item"><span className="nc-swatch pf-away-swatch" /> Không đến được (hero đã fold / không chọn nhánh này trước đó)</span>`.

### U-3 (High) The missing-node notice is far from the control that caused it, and it is a dead end
Screens: `d-25-gap-4-bet.png`, `m-25-gap-4-bet.png` (notice at y≈1900 on mobile, below the 900px "Vì sao xấp xỉ?" panel).
`.pf-missing` (PreflopStudy.tsx:165) is rendered after the "why" panel, so on a phone the user picks "Gặp 4-bet", sees nothing change on screen, and has to scroll two screens to find out why. The text says `xem "Gặp 4-bet shove"` but that's plain text.
Fix: (a) render the notice inside `.pfs-spot`, right under the radio row (or swap places with `.pfs-why` while `missing` is set); (b) make the hint an action: `<button className="link" onClick={() => update({ kind: 'vs4betJam' })}>Xem “Gặp 4-bet shove”</button>` (and `vs3betJam` for the 3-bet case). missingNodeText (src/lib/preflopStudy.ts:404) would return `{ text, target }` instead of only a string.

### U-4 (Medium) The 8-radio row has no structure: the first decision and the later streets are mixed together
Screens: `d-controls.png`, `m-controls.png`, `d-radio-focus.png`.
On desktop the 8 options fit on one line (~1060px) with no grouping. On 375px they wrap into a ragged 2-column layout (second-column x = 142/182/185/185, measured), with "Gặp 3-bet" on the same line as "Gặp open shove". Fix: split into two labelled groups, which also teaches the tree:
```tsx
<fieldset className="pf-nodes"><legend className="small muted">Quyết định đầu</legend>{PF_NODE_LABELS.map(radio)}</fieldset>
<fieldset className="pf-nodes"><legend className="small muted">Sau khi open / 3-bet</legend>{PF_LATER_NODE_LABELS.map(radio)}</fieldset>
```
```css
.pf-nodes { border: 0; padding: 0; margin: 6px 0; display: flex; flex-wrap: wrap; gap: 4px 14px; }
@media (max-width: 480px) { .pf-nodes { display: grid; grid-template-columns: 1fr 1fr; } }
```
Optional: pair each raise node with its shove sibling in the second group (3-bet | 3-bet shove; 4-bet | 4-bet shove; 5-bet shove) so the 2-column grid on mobile lines up by bet level.

### U-5 (Medium) Touch targets of the node radios are 22px tall on mobile
`m-radios` measured 22px label height, 13px input. Below the 40px target, and these are the main navigation of the view. Fix: `@media (pointer: coarse) { .pf-nodes label { min-height: 40px; display: inline-flex; align-items: center; } }`.

### U-6 (Medium) "Trong X% tay đến được đây" is ambiguous
Screens: `d-60-gap-3-bet.png` ("Trong 49.2% tay đến được đây: Defend 47.1% = Call 36.0% · …").
It reads as "49.2% of hands get here", but the 49.2% is actually BTN's open frequency, and the "Defend 47.1%" that follows is a share of those hands. Readers can't tell what the base of each number is. Suggested copy (summaryText, preflopStudy.ts:396):
`BTN đến đây với 49.2% số tay (open). Trong các tay đó: Defend 47.1% = Call 36.0% · 4-bet 6.7% · All-in 4.4% · Fold 52.9%`
For vs4bet/vs4betJam use the hero's 3-bet ("BTN 3-bet 21.7% số tay"), and for vs5bet use "open rồi 4-bet nhỏ". Also: hide zero parts (m-60 open raise shows "All-in 0.0%"), show "Defend = Call" only when more than one non-fold action exists (vs 5-bet shove: "Defend 69.6% = Call 69.6%" is redundant → "Call 69.6% · Fold 30.4%"), and replace "hỗn hợp: 0 loại tay" with "không có tay hỗn hợp".

### U-7 (Medium) Villain-select labels are inconsistent across nodes
Screens: `d-60-gap-3-bet.png` ("Người 3-bet"), `…3-bet-shove` ("Người shove"), `…4-bet` / `…4-bet-shove` ("Người open"), `…5-bet-shove` ("Người 3-bet").
In vs4bet the villain is the 4-bettor but the label says "Người open". In vs5bet it says "Người 3-bet" although that player is the one who 5-bet shoves. Fix (PreflopStudy.tsx:217, 266): label the select by the villain's role in this node, using the FACING_WHAT verb: `Người 3-bet`, `Người 3-bet shove`, `Người 4-bet` (the opener), `Người 4-bet shove`, `Người 5-bet shove`. Keep the aria-label identical to the visible label. The smoke test uses the aria labels, so update it too.

### U-8 (Medium) Detail panel: the "unreached" text and the equity line are hard to parse
Screen: `m-60-vs3bet-dimcell-detail.png` (32o).
- The table still marks "★ tốt nhất" on a hand that never reaches the node, and the note says "dòng trên là phản ứng tốt nhất nếu có" ("the line above"? it's actually the whole table). Suggested: `32o gần như không bao giờ tới đây (BTN đã fold 32o khi open). Bảng trên là phản ứng tốt nhất giả định, chỉ để tham khảo.` Render it above the table with `.st-rare` styling, not muted below it. Change the star to `★ tốt nhất (giả định)` when unreached.
- Equity line: `(equity all-in, chưa tính hiện thực hoá; card removal)` leaves "card removal" hanging. Suggested: `Equity vs range 3-bet của BB: 26.5% — equity all-in (đã tính card removal, chưa tính hiện thực hoá)`. For jam nodes the realization caveat doesn't apply, so drop it there.

### U-9 (Low) On first view, results sit below the fold
Screens: every `d-*.png` (grid starts at y≈1040 on an 800px viewport), and on mobile the grid is 3 screens down.
`whyOpen: true` by default (PreflopStudy.tsx:38) plus 7 bullets puts ~360px (desktop) / ~900px (mobile) between the controls and the answer. Batch 2 makes this worse because users switch nodes a lot. Fix: open it by default only on desktop ≥ 1024px, or shorten it to a 2-line summary with "Xem đủ giả định" collapsed. The QA FIX-3 P-1 requirement (disclosure on first screen) is still met by a one-line summary.
Also, the spot panel ends with ~70px of empty space (status-row min-height plus margins, preflop.css:24) after the selects. Reduce it to one button height without the extra margin.

### U-10 (Low) The quick-stack buttons wrap 6+1 on 375px
Screen: `m-controls.png` (60 sits alone on a second line). Fix: `@media (max-width: 480px) { .pfs-spot [aria-label="Stack nhanh"] { display: grid; grid-template-columns: repeat(7, 1fr); width: 100%; gap: 4px; } .pfs-spot [aria-label="Stack nhanh"] button { padding: 8px 0; } }`. That gives 7 × ~44px, so the targets still pass.

### U-11 (Low) Brand consistency
The new lacquer identity carries through well (buttons, active pill with lacquer underline, gold-leaf header band). Two gaps:
- `.pf-gridnote` / `.pf-narrow` hardcode `#e0b040` (preflop.css:6, 26). Use `var(--warn)`.
- `.pf-cell:focus-visible { outline: 2px solid #fff }` and `.cell.hl` use raw white, while the app token is `var(--focus)`. Use the token so a future theme change reaches the grid.
The action palette (Okabe-Ito fold/call/raise/all-in) is the same in legend, grid and detail. Good. Fold (#2b3642) vs the empty cell (#2C221C) is only 1.26:1, which matters once U-1 removes bars from unreached cells. The hatch then separates "fold" from "never here".

### U-12 (Low) The selected radio is weakly signalled
Screen: `d-radio-focus.png`. The native radio dot (accent #D9C9A3) is the only cue for the current node, while every other selector on the page (stack, filter, sub-tab) uses the `.active` pill. The node title on the result is far away. Fix: `.pf-nodes label:has(input:checked) { color: var(--brand); font-weight: 600; }`. Focus ring is visible (keyboard arrow navigation works).

## Top 5 design improvements
1. U-1 + U-2: give "unreached" hands their own readable hatched style with no action bars, and add a legend entry for it. Keep opacity dimming for the hand filter only.
2. U-3: move the missing-node notice next to the node radios and make "xem Gặp … shove" a button that switches nodes.
3. U-4 + U-5: group the 8 nodes into "Quyết định đầu" / "Sau khi open / 3-bet", use an aligned 2-column grid with 40px targets on mobile, and highlight the checked label.
4. U-6 + U-7 + U-8: rewrite the copy so every percentage states its base ("BTN đến đây với 49.2% số tay (open). Trong các tay đó: …"), name villain selects by their role in the node, and fix the unreached and equity lines in the detail panel.
5. U-9: get the grid onto the first screen by collapsing "Vì sao xấp xỉ?" to a one-line summary by default on mobile (and after first view on desktop), and trim dead space in the spot panel.
