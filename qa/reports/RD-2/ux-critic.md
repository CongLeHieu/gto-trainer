# RD-2 ux-critic: oval table and verdict in Luyện tập > Push/fold ≤ 20bb

Headless Chromium on the build at localhost:4175. Dealt about 7 hands per setup: 2 seats (Bàn của tôi, PKO), 6 (no PKO), 8 (PKO),
9 (no PKO; PKO with timebank 15 s + RNG; Bàn của tôi, PKO), each at 320x568, 390x844, 768x1024, 1280x800. Timebank + RNG also
at 900x800, 1024x768, 1280x720 (not 768). Overlaps measured on the painted text boxes.
Not checked: a real screen reader, Safari / Firefox, satellite, a custom drill. 2 seats without PKO and 6 seats with PKO were not run.

Result: 1 critical, 4 major, 7 minor. No console errors, no horizontal scroll. The look works: one blue, the lotus rim is
the only ornament, the cards and the verdict are what the eye meets first. 6 and 9 seats without PKO are clean at 768 and 1280.

## Critical

**D-1 "Bàn của tôi" with PKO, 9 seats: the table cannot be read on a phone.** 390 and 320, every hand.
Each seat has 4 lines (position, ghế, stack, KO), 5 for the shover. At 390, UTG covers BB by 36x10 px, SB covers BB by 29x11,
the bet "14.2" is printed over "KO 1× / shove", and "UTG+1" lies on the petals. At 768 and 1280 neighbouring seats still overlap
(KO line over the next position, up to 20x7 px; 15 px high with a shover).
Fix (tried in the page at 320 / 390 / 900 / 1280: no seat overlap left at 900 and 1280, one of 9x4 px at 390, small ones at 320):
- `.ov .dr-seat:not(.dr-hero) .dr-seatno { display: none }` (keep it in the hero pill; use `sr-only` if it should be read out);
- drop the "shove" line (D-2);
- phone plate taller: `@container (max-width: 479px) { .ov { --plate: 356px; --rx: 33%; --ry: 122px; } .ov-bet { --r: .5 } }`, and the
  `tall` entry of `PLATES` to 342 x 356. Text still touches the petals at the top and sides: pull the top seats in, or thinner rail.
- at 320 also hide `.ov-cards` of seats that only wait, or put KO on the stack line.

## Major

**D-2 The shove chip is printed over the shover's seat.** 6, 8 and 9 seats at 320 / 390, PKO or not, and 9 seats at 900 (two columns),
mostly when the shover sits beside the player. 8 seats, 390: "13.5" over "UTG"; 9 seats, 390: "10.5" over "UTG+1". These are the two
facts the decision depends on. The seat also shows the full stack and the same chips in front, so 13.5bb looks like 27bb; at a real
table an all-in player has nothing behind.
Fix: for the shover replace the stack line with "all-in" (or hide the "shove" line) and keep the amount on the chip only; `--r: .5` on
narrow plates. SeatOval.tsx seat markup, seatOval.css `.ov-bet`.

**D-3 320x568: the buttons of the first hand are behind the bottom bar, also with the timebank running.**
Bar starts at 511 px; buttons at 552-596 (6 seats), 611-655 (8, PKO), 710-754 with timebank + RNG, where the clock is hidden too.
Later hands are scrolled the other way, so the buttons show but the upper half of the table is cut off.
Cause: DrillRun.tsx SpotView, `scrollIntoView({ block: 'nearest' })` on a block taller than the screen aligns its top the first time and
its bottom later. Fix: scroll `.dr-actions` instead (with the same `scroll-margin-bottom` as `.dr-next button`), and save height: RNG rule
behind a term popover (3 lines at 390), "Stack ghi trước…" once in the settings or glossary.

**D-4 The page moves after most answers, and back on the next hand.** The table jumps when the verdict appears.
390: +80 px on the first answer, then 49-64 px down and up again on every hand. 1280x800: +50 (6 seats), +87 (8, PKO). 1280x720: 20 px back and forth.
900 and 1024: 20-83 px. The eye loses the cards at the moment the verdict should be compared with them.
Cause: buttons (37-44 px) are replaced by verdict + Tiếp (120 px or more), and the new-hand check measures the whole block
including the note under the buttons. Fix: reserve the height (`.dr-actions { min-height: 128px; align-content: start }` in `.ov-spot`),
or put "Tiếp" beside the verdict from 480px; measure the bottom of `.dr-actions`, not of `.dr-spot`.

**D-5 Screen reader: the verdict may not be announced.** DrillFeedback.tsx `Verdict`.
The `aria-live` element is inserted together with its text (confirmed with a MutationObserver), which many screen readers skip, and focus
moves to "Tiếp" at the same time. A player who cannot see hears only "Tiếp, button".
Fix: `id` on the grade and line, `aria-describedby` on "Tiếp"; or an always mounted `<div aria-live="polite">` in SpotView that receives the text.

## Minor

**D-6 In "Bàn của tôi" the seat number is bold and the stack is not.** `.ov .dr-seat > span:first-of-type` hits `.dr-seatno`
(computed: "ghế 9" 600, "13.1bb" 400). seatOval.css line 10. Fix: give the stack a class (`.ov-stack`) and style that.

**D-7 Eight brown bounty labels.** `.dr-bounty` uses `--warn`, the colour of "Hơi lệch", against "nothing else in the chrome has a colour"
(DESIGN-TOKENS). With 9 seats it is the loudest thing on the plate after the cards. Fix: `.ov .dr-bounty { color: var(--muted) }`.

**D-8 "KO 1.25×" is not explained on screen.** The hero pill says "bounty", the others "KO", the summary "1× bounty ≈ 5.49bb".
Fix: summary "KO 1× (bounty) ≈ 5.49bb", or "KO" in the pill as well.

**D-9 "All-in lại 15bb" wraps to two lines and is taller than Fold and Call.** 390 and 900, when there are three buttons.
Fix: `.ov-spot .dr-actions { align-items: stretch }`.

**D-10 The seats are one run of text for a screen reader.** "UTG 13bb bounty 1.5× fold UTG+1 29.5bb…". Chips in front are not read (the prompt
covers the shove). Fix: `role="list"` on a wrapper, `role="listitem"` on each seat.

**D-11 Larger text breaks the plate.** With the font tokens at 150 %, seats and petals overlap at 1280 (9 seats, Bàn của tôi, PKO). All
positions are px. Fix after D-1: `--plate` and `--ry` in `rem`, tokens included.

**D-12 Two lines before the hand say little.** Title "Drill giải đấu — push/fold ≤ 20bb" repeats the tab, then a row with only "Cấp 1 — Cơ bản"
and "Đổi cài đặt". Together about 100 px, the height missing in D-3 and D-4. Fix: while a drill runs, hide the h2 visually and
make the button a small text button.

## Good, keep

Grade readable by word, shape and colour; loss in bb on one line. Fold / Call look alike and point at no answer. Fold, Call, all-in order as at a
real table. Folded seats are grey without cards. Dealer button, clockwise order and heads-up (SB has the button) are right. Focus ring on "Tiếp"
is clear; F / S / C / Space work. Opening the settings keeps focus on the button.
Timeout says "hết giờ, tự fold". Touch targets of Fold, Call and Tiếp are 44-48 px on phones.

## Top 5 design improvements

1. Seats of at most three lines: no seat number, no "shove" line (D-1, D-2).
2. Taller plate on phones, text clear of the petals (D-1).
3. No page movement between decision, verdict and next hand (D-3, D-4).
4. Verdict tied to "Tiếp" for screen readers (D-5).
5. Bounties in grey, stacks in bold: only cards, stacks and verdict stand out (D-6, D-7).
