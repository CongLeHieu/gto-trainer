# FIX-3 (B-71 copy pass): poker-critic audit

Scope: the glossary in `docs/BACKLOG.md` "## Next" and `git diff origin/main...HEAD -- src` on `fix/copy-pass` (c812c09).
Read-only. Browser probe: `qa/scripts/fix3-poker-critic.cjs` (build served on :4175, server stopped afterwards; 0 console errors).

**Verdict.** The terminology is correct tournament usage, and every one of the 42 string changes in the spec landed. No
poker maths changed. One major issue: the Preflop 15–60bb view, which is the least exact model in the app, no longer
shows its approximation label anywhere on the first screen. Three minor leftovers or ambiguities are listed below.

## Terminology verdict (the questions asked)

| Term | Verdict |
|---|---|
| **Open shove (được fold tới)** | Correct. "Open shove" is the standard MTT term for a first-in jam, and "được fold tới" is how Vietnamese players actually say "folded to you". In the HU/SB-vs-BB case, "được fold tới" is still true. Titles keep the "{pos} shove khi được fold tới" form, which matches the selector. |
| **Gặp shove (call / fold)** (push/fold) | Correct. In the push/fold model the only shove that can happen is an open shove, and the hero can only call or fold, so the "(call / fold)" suffix describes the decision exactly. "Gặp" is natural Vietnamese (other options would be "đối mặt" or "vs"). |
| **Gặp shove** (Preflop 15–60bb, node `vsJam`) | Accurate, but less specific than it could be. See P-3. In the preflop solver, `vsJam` is "facing an *open* jam, fold/call" (`src/lib/preflop.ts:101, 853, 910`), so the label is not wrong. In this view, though, other shoves do exist (the reshove after an open, 3-bet jams, 4-bet jams), and those are exactly the 15–30bb spots students look for. |
| **Gặp open raise** | Correct, and unchanged. |
| shove / call / fold kept in English | Correct, and this is how Vietnamese MTT players talk. The session report now shows "fold → shove", which matches the drill's S / C / F buttons. "all-in" survives only as a noun ("equity all-in", "all-in 2 người", "all-in bằng blind" at `MultiPushFold.tsx:216`) and in the preflop "All-in" size legend, as the glossary intends. |
| **Giải** (solve button) | Acceptable: "giải" as a verb means "solve". There is a homonym risk, see P-4: on the same screens, "giải" also means *tournament* ("Thiết lập giải", "theo thiết lập giải", "Heads-up cuối giải", "thắng giải"). |
| Ranges: Cọ tô / Range dạng text / Text → lưới / Lưới → text / Xoá lưới | Clear. The arrows make the direction of import and export clearer than before. |
| Tab "Push/Fold" | Correct fix. The old name "8–9 người" was wrong for 2-, 6- and 7-max tables. |

## Findings

### P-1 (major): Preflop 15–60bb has no visible approximation label until you scroll past the results
- **Evidence.** The browser probe (1280×800, Study → Preflop 15–60bb, BTN RFI 25bb, first visit) gave these results:
  - results title `"BTN open (RFI) — 25bb — chipEV Dữ liệu tính sẵn"` at y=481;
  - `details.pfs-why` ("Vì sao xấp xỉ?") at **y=1302** of a page 1650px tall;
  - zero elements containing "xấp xỉ" inside the first viewport.

  Before FIX-3, the label appeared three times above the fold: the h2 badge, the title badge, and "(xấp xỉ)" on the view
  toggle. All three were removed (`src/components/PreflopStudy.tsx:109, 269`, `src/components/StudyTab.tsx:58`). The
  only one left sits *below* the results (`PreflopStudy.tsx:150–151`, rendered after `<Results>`). The spec claims "it
  is open on the first visit, so it is visible", but open is not the same as visible: it is about 500px below the fold.
- **Why it matters.** This view uses the weakest model in the app. Its own text says postflop play is a heuristic, not
  solved; 87s–54s are folded at every stack while weak offsuit Kx/Qx get opened; and the opener faces a reshove about
  42% of the time versus 25–32% in reference charts (`PreflopStudy.tsx:153, 156`). Meanwhile, the only badge left next
  to the chart title is "Dữ liệu tính sẵn" ("precomputed data"), which sounds authoritative. A screenshot of the chart
  now carries no warning at all. CLAUDE.md asks for approximations to be labelled honestly. Push/fold views, which are
  much more exact, still carry their label in an h3 or the intro.
- **Fix (copy only, no state change).** Pick one of these:
  - (a) Move `<details className="panel pfs-why">` above `{report && <Results…>}` at `PreflopStudy.tsx:149–150`.
  - (b) Keep it where it is, and append the canonical suffix to the h2 at `PreflopStudy.tsx:109`, giving
    "Study — Preflop 15–60bb (xấp xỉ, không phải solver đầy đủ)". This follows the glossary's rule of one disclosure
    per view, in the heading, and matches what the Push/Fold, Nash and Study push/fold views do. The "Vì sao xấp xỉ?"
    summary then reads as the explanation rather than a second label.

  Add a smoke assertion that "xấp xỉ" is inside the first viewport of each view.

### P-2 (minor): The session report still prints "Call vs shove" / "Call vs CO shove"
- **Evidence.** `src/lib/drillReport.ts:194–196`, `situationText()`: `'Open shove'`, `` `Call vs ${opener} shove` `` and
  the fallback `'Call vs shove'`. These fill the "Tình huống" column of the worst-mistakes table. "Call vs shove" is a
  variant the glossary explicitly bans. The spec says this function "already uses the canonical form", but it does
  not: the canonical node form has the hero first ("{hero} call vs {opener} shove"), and the group table on the same
  report uses "Gặp shove (call / fold)" (`drill.ts:48`). `tests/fix3.test.ts` scans only `src/components/*.tsx`, so it
  cannot catch this.
- **Fix.** Return `'Gặp shove'` as the fallback, or `` `Gặp ${opener} shove` ``. Alternatively, keep the compact
  shorthand but make it match the node titles: `` `call vs ${opener} shove` ``, lowercase per the glossary rule for
  sentences. Extend the fix3 source scan to `src/lib/*.ts`.

### P-3 (minor): "Gặp shove" in Preflop 15–60bb can be read as "my open got reshoved"
- **Evidence.** `PreflopStudy.tsx:28` (`['vsJam', 'Gặp shove']`) and `:274`. The node is the responder facing an *open*
  jam. At 15–30bb, though, the spot students most often look for is "I opened and got reshoved". The model contains
  that spot internally (the opener's `vsResponderJam` node, `preflop.ts:371`), but it is not offered as a choice. The
  old label "Gặp open all-in" was clearer here. The hero list only offers seats behind the opener, so the title
  ("BB vs CO shove") resolves the meaning once a student is looking at it. The selector itself is still ambiguous.
- **Fix.** Use **"Gặp open shove"** as the Preflop label. It pairs naturally with "Gặp open raise", which sits next to
  it. Optionally use "Gặp open shove (call / fold)" in push/fold too, so the glossary keeps a single term. Update
  the hint at `PreflopStudy.tsx:274` to match.

### P-4 (minor): "Giải" (solve) sits next to "giải" (tournament)
- **Evidence.** On the Push/Fold tab (probe text), the "Giải" button appears together with "Nhiều người (theo thiết lập
  giải)", "Stack từng ghế (thiết lập giải)" and "…mình thắng giải". In Preflop, the "Thiết lập giải" link
  (`PreflopStudy.tsx:171`) is in the same panel as the "Giải" button. HU has "Heads-up cuối giải" (`SolverTab.tsx:66`).
  The spec chose "Giải", and the busy state "Đang giải…" makes the verb reading obvious, so this is not a correctness
  bug. A bare one-word button labelled "Giải" in a tool about *giải* (tournaments) is still a small stumble.
- **Fix (optional).** Consider "Giải ngay" or "Chạy solver" for the button, and keep "Đang giải…" for the busy state.
  This also removes the substring overlap with "Giải {S}bb" and "Giải stack này", which today depends on `exact: true`
  in every selector.

### P-5 (minor): The Nash chart opener buttons still read "Call vs UTG"
- **Evidence.** `src/components/NashChart.tsx:144` gives the group `aria-label="Call vs vị trí"`, and `:147` labels each
  button `` `Call vs ${l}` ``. Study now labels the same choice "Người shove" (`StudyTab.tsx:180`). "Call vs UTG" is
  readable shorthand, but it is the "Call vs …" form that the glossary moved away from.
- **Fix.** Label the buttons with just the position (as the push kind already does) and set the group aria-label to
  "Người shove". This mirrors `StudyTab.tsx:180`.

### P-6 (minor): The "Bàn của tôi" sentence lost "xấp xỉ" where it mattered most
- **Evidence.** `src/components/DrillTable.tsx:59` now reads "Ghế sâu hơn 20bb vẫn có trong lời giải (mô hình
  push/fold) nhưng…". This sentence is about seats *deeper than 20bb* being solved as push/fold, which is where that
  model is least valid. The drill's only remaining disclosure, the MiniGrid caption at `DrillFeedback.tsx:75`, appears
  only after an answer.
- **Fix.** Use "(mô hình push/fold, kém chính xác khi > 20bb)". This states the limitation without repeating the word
  "xấp xỉ", so it does not break the rule of one disclosure per view.

## Checked, no issue
- Every remaining `all-in` in `src` (grep) is a noun, an equity term or preflop prose that the spec puts out of scope.
- The rare-node hints are poker-correct: shallow stacks lead to open shoves and deep stacks to open raises
  (`PreflopStudy.tsx:274`).
- `levelDesc` / `upNote` (`drillLevel.ts:61, 79`) read naturally.
- The Nash chart and Study titles share one form: "{hero} call vs {opener} shove (người giữa đã fold)".
- "Equity vs range shove của X" and "không open shove" are fine.
- The remaining push/fold disclosures (MultiPushFold.tsx:227, SolverTab.tsx:68, NashChart.tsx:176, StudyTab.tsx:127,
  DrillFeedback.tsx:75) are each in their view's assumptions block.

## Ideas
- Add a Preflop node for "opener facing a reshove" (`vsResponderJam` is already solved). It is the most-studied 15–30bb
  MTT spot. It would also remove the ambiguity in P-3.
- Add a short "Thuật ngữ" glossary popover (open shove, reshove, 3-bet jam, gặp shove, effective stack), linked from
  each view's assumptions block. This would complement B-66.
