# B-45b tester

Code at c6dc990, existing `dist/`, preview on 4173. Typecheck, unit tests, build and smoke not rerun (as instructed). Signed-out only: account history, RLS and sign-in / sign-out were not tested. No unit tests added.

| Check | Result |
|---|---|
| Level changed mid-hand, while dealing, during a replay; 7 fast changes; 6 fast "Chia lại" | pass |
| "Chia lại" during a replay ("Drill lại dừng", remaining count) | pass |
| Phiên mới, then the old report (also after a settings change), then its replay | pass |
| Table change (8-max to HU) then replay: recorded table kept, no Study link; "Áp dụng" deals HU | pass |
| Ante / open size: replay of stored rows recorded with other ante / open size deals; graded numbers not compared | pass |
| Timebank: settings dialog, tab switch, view switch, "Chia lại", timeout recorded once | pass |
| ICM: re-deal near the timeout; replay after a stage change warns, no timer | pass |
| HU at Cấp 1-4 and Tự chọn, HU Study link | pass |
| Corrupted localStorage (4 keys: bad JSON, wrong types, null, empty, odd rows) | pass |
| Push/fold drill: Cấp 4 roll + 10 s, pauses, timeout, own toggles, promotion 1 to 2 | pass |
| Preflop promotion 1 to 2, next hand counts at Cấp 2 | pass |
| Two tabs open, signed out: history kept | **fail (T-1)** |
| Old script `qa/scripts/tb-tester.cjs` | **fail (T-2, script)** |

No page or console errors in the preflop runs, nor in the push/fold Cấp 4 and promotion runs.

## T-1 (minor): two tabs overwrite each other's local history
- Repro: signed out, open the preflop drill in tabs A and B. Answer 2 hands in A, wait 1.5 s, answer 1 in B, wait 1.5 s. Read `gto.pfDrillHistory:anon`.
- Expected 3 rows; actual 1 (A's two are lost).
- Cause: `save()` in `src/components/preflopDrillRun.ts` writes the whole in-memory list loaded when the view opened, without re-reading storage.
- Not specific to this diff's design: the push/fold drill loses rows the same way (reproduced, 1/3; `appendLocal` in `src/components/DrillTab.tsx`). Best fixed in both or put in the backlog.

## T-2 (minor, QA script only): `tb-tester.cjs` crashes at line 98
- Repro: `node qa/scripts/tb-tester.cjs http://localhost:4173` stops after 8 passes with `Cannot read properties of undefined (reading 'spot')`.
- Likely cause: it reads `gto.drillHistory:anon` right after the answer, but writes are debounced by 1 s (`src/lib/debouncedStore.ts`). With a 1.5 s wait the record is there and correct, so not an app defect.
- Its remaining checks did not run; `b45b-tester-pf.cjs` covers the main ones.

Scripts: `qa/scripts/b45b-tester-edges.cjs`, `b45b-tester-edges2.cjs`, `b45b-tester-pf.cjs`. The two-tab checks in the last two fail until T-1 is fixed.
