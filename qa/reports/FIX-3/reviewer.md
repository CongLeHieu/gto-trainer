# FIX-3 (B-71 copy pass): reviewer report

Branch `fix/copy-pass` (worktree /home/user/wt-fix-copy-pass), reviewed `git diff origin/main...HEAD` against the
spec under "## Next" in docs/BACKLOG.md.

## Verdict

The copy pass is clean and I found no blocking issues. All 42 rows of the "Exact string changes" table are applied as
specified. There are no logic changes: every hunk under `src/lib` (drill.ts, drillLevel.ts, preflopStudy.ts, study.ts,
workerError.ts) edits only a string literal or a comment, and `git diff --stat src/lib` lists exactly those 5 files.
The only non-string edits under `src/components` are the ones the spec allows: the unused `WHY` const, the `.pf-approx`
CSS rule and the `ACTION_WORDS` / `actionWord()` removal. That removal does not change behaviour beyond the words,
because the old map already fell back to the raw action (`?? a`).

What I ran:
- `npx tsc -p .` passed.
- `npx vitest run`: 65 files, 1142 tests passed.
- Production build into the scratchpad, with `vite preview` on port 4179 (not the primary dist).
- `smoke.cjs`, copied to the scratchpad so the tracked `smoke-results.json` stays untouched: 136/136 passed, no console errors.
- `fix3-tester.cjs`, also copied to the scratchpad: 34/34 passed, covering AC 3, 4, 6, 8 and 9 and the 390 px checks.

I left the worktree clean except for `qa/` and kept my repro probe in `qa/scripts/`.

## Findings

### R-1 (minor): the session report can still render the banned "Call vs shove" (CONFIRMED)
`src/lib/drillReport.ts:196`
```ts
return x ? `Call vs ${positionLabels(x.n)[x.node.opener]} shove` : 'Call vs shove';
```
- **What's wrong.** AC 6 says "Call vs shove" occurs nowhere in the rendered app. This fallback is reached whenever
  `spotNode()` rejects a call record's spot, for example a legacy or corrupt row from Supabase or localStorage with no
  `stacks`.
- **Repro.** `npx vite-node qa/scripts/fix3-reviewer-situation.mts` prints
  `{"ok":["BB","Call vs BTN shove","fold → call"],"legacy":["Không rõ","Call vs shove"]}`. The worst-mistakes row
  then reads "Không rõ | Call vs shove | fold → call".
- **Why the tests missed it.** The spec says drillReport.ts:194–196 "already use the canonical form". That is true for
  the well-formed branch, which matches the compact shorthand "{hero} call vs {opener} shove" with the hero in the
  "Vị trí" column. It is not true for the fallback. The banned-string scan in `tests/fix3.test.ts:34-41` only reads
  `src/components/*.tsx` and `src/App.tsx`, so it cannot see `src/lib`.
- **Should it change? Yes.** It is a one-literal change with no logic. Change the fallback to `'Gặp shove'`, the
  glossary prose term. It also pairs naturally with the open branch's `'Open shove'`, which is the glossary prose term
  for the other spot. Keep the well-formed `Call vs {pos} shove`, since it is the accepted title shorthand.
- **Follow-ups.**
  - Add a unit test with a spot that has no `stacks` and expect `'Gặp shove'`.
  - Add `src/lib/drillReport.ts` to the AC 2 file list. It is a string-only edit, but AC 2 enumerates the allowed
    `src/lib` files.
  - Optionally widen the fix3 banned scan to `src/lib/*.ts` for the phrases that must never render ('Call vs shove',
    'Facing shove', 'Gặp open all-in', 'tất tay'). Do not include `'Solve'`, because identifiers like `coldSolve` and
    comments would trip it. Match quoted literals only.

### R-2 (minor): the AC 4 check in fix3-tester is weaker than the criterion (CONFIRMED by reading)
`qa/scripts/fix3-tester.cjs`, the "Preflop: one exact "Giải" button at most…" check.
- **What's wrong.** AC 4 requires exactly one exact-name "Giải" button after "Huỷ" in Preflop 15–60bb. The script
  asserts "at most one", so a regression that hid the solve button after cancelling would still pass.
- **Fix.** Click "Huỷ" during a preflop solve, then assert
  `getByRole('button', { name: 'Giải', exact: true }).count() === 1`. QA-only.

### R-3 (minor, optional): mixed terms in the same Preflop paragraph (PLAUSIBLE copy nit)
`src/components/PreflopStudy.tsx:119` vs `:121`
- **What's wrong.** At ≤ 20bb one paragraph now reads "…phần all-in / fold được giải chính xác. Study push/fold (chỉ
  shove / fold, …)". That is two names for the same push/fold action in adjacent sentences.
- **Is it in scope?** The glossary keeps "All-in" as the preflop action name, so this is defensible and was not in the
  table. If the poker-critic or ux-critic agrees, change line 119 to "phần shove / fold". Otherwise leave it for B-66.

### R-4 (minor, out of scope): the Nash chart opener picker still uses "Call vs {pos}" (PLAUSIBLE)
`src/components/NashChart.tsx:144-147`
- **What's wrong.** Under "Gặp shove (call / fold)" the opener buttons read "Call vs UTG" and so on, with group
  aria-label "Call vs vị trí". The equivalent control in Study push/fold is now labelled "Người shove"
  (StudyTab.tsx:180-181).
- **A11y.** Label and visible text are consistent: the aria-label is a group name, and each button's name equals its
  text. So this is not an a11y defect, only a terminology difference between two tabs.
- **Fix.** Candidate for B-66. A group aria-label of "Người shove" would align the two tabs without changing the
  button text.

### R-5 (minor, out of scope): user docs still carry the old names (CONFIRMED by grep)
- `docs/PREFLOP.md:255` and `:277` say "Gặp open all-in".
- `README.md:10` says "Preflop 15–60bb (xấp xỉ)", "Gặp open all-in" and "call vs shove".
- `README.md:13` says "Push/Fold Solver".

The spec's file list excludes docs, so this does not block the PR. Queue a docs follow-up so the README matches the UI.

## Checked with no issue
- **Leftover old strings in `src/`.** No "Solve" in visible text, button names, aria-labels or error defaults; the
  remaining hits are identifiers and comments. "Facing" appears in comments only. "tất tay", "8–9 người",
  "Gặp open all-in", "pf-approx" and "vs shove từ" are all gone. The remaining "all-in" uses are nouns ("equity
  all-in", "thua all-in", "all-in 2 người", "(all-in bằng blind)"), preflop action names (PreflopStudy.tsx:115, 155,
  157) or tooltips, all allowed by the glossary. The "xấp xỉ" hits are the one disclosure per view plus the exempt
  notes (MultiPushFold.tsx:172, StudyTab.tsx:302, IcmTab, TournamentSettingsDrawer, preflopStudy.ts:288).
- **Tab rename.** The tab state is not persisted (`useState<Tab>('Trainer')`), so no stale stored value can point at
  the old "Push/Fold 8–9 người" name. Nothing else in `src` references the old tab name.
- **Ambiguous QA selectors.**
  - Every `getByRole('button', { name: 'Giải' })` uses `exact: true`.
  - The `button.primary` textContent checks compare with `===`. The only primary buttons containing "Giải" or "Đang"
    are the solve buttons; "Giải {S}bb" and "Giải stack này" are not `.primary`.
  - `'Push/Fold'` is only used as `nav button` + `hasText`. The case-insensitive substring would also match
    "Push/fold ≤ 20bb", but that toggle is outside the only `<nav>` (App.tsx:48).
  - `'Preflop 15–60bb'` uses `exact: true` everywhere it could hit "Xem Preflop 15–60bb".
  - The non-exact radio `'Gặp shove'` and `/Gặp shove/` selectors are unambiguous. Tabs and Study views are mounted
    one at a time, and the drill's "Gặp shove (call / fold)" is a checkbox, not a radio.
  - The Ranges buttons use `exact: true`.
- **Remaining old strings in `qa/scripts` and `bench`.** Only comments, `rec()` descriptions and intentional negative
  checks remain (`OLD` list and `.pf-approx` count 0). No bench metric ids changed.
- **Tests.** The only edits are string expectations. `b4-fix.test.ts` `not.toMatch(/Solve/)` became
  `not.toMatch(/"Giải"/)`; the quotes are needed because "Lỗi khi giải" contains "giải", and the check is still
  meaningful. The new `tests/fix3.test.ts` matches the spec.
- **A11y.** "Người shove" now equals its aria-label (StudyTab.tsx:180-181), so label-in-name holds. The Nash radios'
  accessible names come from the label text. No aria-label in `src` still names Solve, Import, Export, Clear, Brush,
  Facing or Call vs shove.

## Files
- /home/user/wt-fix-copy-pass/src/lib/drillReport.ts (R-1, line 196)
- /home/user/wt-fix-copy-pass/tests/fix3.test.ts (R-1 scan scope)
- /home/user/wt-fix-copy-pass/qa/scripts/fix3-tester.cjs (R-2)
- /home/user/wt-fix-copy-pass/qa/scripts/fix3-reviewer-situation.mts (R-1 repro)
- /home/user/wt-fix-copy-pass/src/components/PreflopStudy.tsx (R-3), /home/user/wt-fix-copy-pass/src/components/NashChart.tsx (R-4)
