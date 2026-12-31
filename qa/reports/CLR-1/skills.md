# CLR-1 — required checks

## simplify

Applied (behaviour and visible text unchanged):
1. `src/components/PreflopDrill.tsx`: verdict note (`pfdTopNote`), loss tail (EV mất … + ICM suffix), `isBest` and `marked(i)` computed once in `Spot`.
2. `src/lib/drillPreflop.ts`: `pfdTopNote` "ngang" case uses `pfdEven` (equivalent given `chosen !== top`).
3. `src/components/DrillFeedback.tsx`: $EV row as plain JSX branches, one `buyIns` helper (non-finite → '—') for the EV and the difference; `signed` from `../lib/format`; seat % via `pct(x * sat, 1)` (also `SessionReport.tsx` worst-mistakes row; same expression, same output).
4. (part) `src/lib/drillReport.ts`: whether a record has a table size is read once in `readInput` (`noTs`); `replaySpot` no longer re-reads `s.ts`.
5. `src/lib/format.ts`: `FIX2` / `SIG3` module constants, `fmtNum` formatters cached by decimals in an array; no per-call key or options object; `fmtInt` comment fixed.
6. `src/components/PlayMini.tsx`: `chips = fmtInt` alias dropped.
7. `src/lib/drill.ts`: `stageKey(stage, playersLeft, seats)` ('ftBubble' | stage); `stageLabelOf` and `drillReport.ts stageKeyOf` use it (no label-string comparison). The DrillRun header's `table.stage` branch left as is (it labels every table stage, the report collapses them — different rule).

Skipped:
- 4 (part) writing `ts` only when seats < event table size: without `ts` a full-table record is indistinguishable from a pre-R-2 record, and `replaySpot` then prefers the current settings' table size — a behaviour change for full-table replays. Kept `ts` on every record.
- By decision: shared stats-table header component; moving the ICM EV format into `study.ts formatEv`; IcmTab / TournamentSettingsDrawer.

Checks: `npx tsc -p .` OK, `npm run typecheck:tests` OK, `npm test` 149 files / 2195 tests passed, `npm run build` OK, smoke 209/209 passed.

## code-review (medium, --fix)
Two important findings, both fixed: DrillFeedback $EV row printed "NaN buy-in" for a non-finite shove − fold difference (now "—"); TourneyRun finish line rounded accuracy to nearest instead of down (now `fmtFloor`, consistent with the promote-at-90 rule).

## security-review
No findings. No new unsafe sinks or Supabase calls; the stored `ts` field is read back through a numeric allowlist (`TABLE_SIZES`, ≥ seat count) with fallback.

## Skipped agents
None skipped. `player` runs in the verify step on the fixed screens (with tester and realism-checker).

## Pass 2 diff (fixer pass 2, 8 files)
- code-review (low, --fix): no findings.
- simplify: reviewed by hand; the shown-EV helpers (`shownEvBb`, `shownGap`) are shared by the score, the note and the RNG line; nothing to merge further.
- security-review: text and rounding only, no new sinks or data paths; no findings.
