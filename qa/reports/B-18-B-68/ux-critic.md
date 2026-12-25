# UX critic: B-18 / B-68 (FGS selector, ICM <-> FGS comparison, ICM field rows)

Commit 60e4719, production build in Chromium at 1280x800 and 390x844. Screenshots are in `/tmp/ux/` only (not committed).
Seeds: default 8-max PKO mid; 9-max bubble (151 left); 9-max final table; 3-handed with seat stacks; satellite with everyone seated.
No blocker (P1). 3 medium (P2), 7 low (P3).

## Findings

**D-1 (P2) FGS is unexplained until it is switched on.** `FgsSelect.tsx:10-12`, `StudyTab.tsx:234`, `MultiPushFold.tsx:83`
At value 0 the row reads only "FGS [không (ICM ngay sau ván này)]". The note appears only when FGS >= 1. With beginner mode off, `Term` is plain text (`Term.tsx`), so there is no definition either. Seen in the seeded (existing user) runs; `a-pf-fgs-busy.png` shows the plain label.
Fix: visible label "Tính trước (FGS)"; options "Không (ICM thường)", "1 ván", "2 ván", "3 ván"; and show a one-line hint at 0: "FGS: tính thêm các ván sắp tới, ai sắp phải trả blind."

**D-2 (P2) Push/Fold shows contradictory text during the wait.** `MultiPushFold.tsx:168`; `a-pf-fgs-busy.png`
While solving (9.3 s for 9-max), the results panel still says 'Bấm "Giải" để giải lại', but that button is disabled and reads "Đang giải…". The old wait was under 1 s, so this is now noticeable.
Fix: pass `busy` to `Results`; when busy: "Đang giải theo thiết lập mới — bên dưới là kết quả của lần giải trước."

**D-3 (P2) The ICM <-> FGS comparison does not say what the difference means.** `StudyTab.tsx:308`
The other two comparisons have an explanation panel (`IcmExplain`, `BountyExplain`); this one has none. Common results are "Đổi hành động: 0 tay" (default 8-max, final table) or 2 hands (bubble), which a non-expert can read as a broken feature. 3-handed with 3 hands: 34.5% -> 39.4%, 10 hands changed.
Fix: short `FgsExplain`: why FGS moves ranges (the next blinds cost chips), the equity needed to call ICM -> FGS on call nodes, and for 0 changes: "Ở tình huống này FGS không đổi hành động nào; khác biệt thường rõ hơn khi ít người, stack ngắn."

**D-4 (P3) "ICM" labels cover ICM + FGS results.** `StudyTab.tsx:504-507`; `1280-4-study-cmpicm-fgs1.png`
In chipEV <-> ICM with FGS on, the grid is titled "ICM + FGS 1 ván", but the explanation says "Vì sao ICM khác chipEV" and, by code, "→ ICM x%" for the equity needed.
Fix: use `names[1]` in both places; add "Bubble factor tính theo ICM thường" next to that table (now only in the assumptions list).

**D-5 (P3) The option limit is not explained.** `FgsSelect.tsx:13`, `StudyTab.tsx:137`, `MultiPushFold.tsx:234`
5+ players see only 1 hand, 4 see 2, 2-3 see 3, while the assumptions promise "1–3 ván" to everyone.
Fix: in the note: "Bàn này tối đa {max} ván (2–3 người: 3, 4 người: 2, từ 5 người: 1)".

**D-6 (P3) The time hint misses small tables.** `FgsSelect.tsx:21`
Measured: 9-max 6.2-9.3 s, matching "5–15 giây". 3-handed with 3 hands took 4.6-5.5 s with no hint, since it appears only for n >= 7. Slower phones were not measured.
Fix: also show "Có thể mất vài giây." for 2 or more hands.

**D-7 (P3) Progress is noisy for screen readers and small for everyone.** `StudyTab.tsx:123`, `MultiPushFold.tsx:124`
`role="status"` text changed about 25 times per solve, so a screen reader may announce many percentages. In Push/Fold it is a bare "5%" in muted small text. Progress itself moves steadily, a good result.
Fix: `<progress aria-label="Tiến độ giải">` plus aria-hidden percentage; keep the live region to "Đang giải…" and "Đã giải xong".

**D-8 (P3) Keyboard focus is lost.** `MultiPushFold.tsx:121`, `StudyTab.tsx:120-126`
After pressing Giải (button becomes disabled) or Huỷ (button removed), `document.activeElement` is BODY. This pattern predates the diff, but Huỷ matters more with long solves.
Fix: focus Huỷ when the solve starts from Giải; focus Giải after cancel.

**D-9 (P3) Pointers to FGS are too broad.** `glossary.ts:40`, `IcmTab.tsx:420`
They say "Study", but the selector exists only in Study's Push/fold view; Preflop 15–60bb has its own ICM without FGS.
Fix: "Study (Push/fold ≤ 20bb) và Push/Fold".

**D-10 (P3) Choosing "không" inside the FGS comparison closes it silently.** `StudyTab.tsx:223-226`
The active button jumps to "Một lời giải". Sensible, but unexpected.
Fix: omit the 0 option while `compare === 'fgs'`.

## Checked and fine
- No page-level horizontal scroll at 390 px; the selector fits (254 px wide) and selects/buttons are 40 px high there. The FGS term trigger is 30 px high (existing `.term` style).
- Seated satellite: both ICM comparisons are disabled, the reason is visible as text, and the FGS selector is hidden.
- "Mô hình EV" is locked to ICM during the FGS comparison. The select has an accessible name.
- Cancel took 63 ms; Giải returned and the old result stayed marked as stale.
- ICM tab: three clear rows (ngắn / vừa / lớn) with count and stack; the table scrolls inside its panel with a hint.
- Action colours, legends and grid titles match the other comparisons. No page errors.

## Not checked
Real phones, a real screen reader, 4-6 players, FGS with bounty, and the ICM <-> FGS comparison on a call node.

## Top 5 design improvements
1. Plain label and hint for FGS at value 0 (D-1).
2. Correct "solving" message over old Push/Fold results (D-2).
3. Explanation panel for ICM <-> FGS, including the 0-change case (D-3).
4. Name FGS wherever its numbers are shown (D-4).
5. Real progress bar with a quiet live region (D-7).
