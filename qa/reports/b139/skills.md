# B-139 (waits in the push/fold drill) and B-132 (call ranges at final tables)

- Checks: typecheck, tests, build, smoke, `qa/scripts/drill-wait.cjs` before and after, `qa/scripts/allin-calls.mts` (152 answers).
- `/code-review low --fix`; `/simplify`, `/security-review` by hand: a handful of lines in `DrillRun.tsx`, no input from outside.
- No QA agents: which hands are dealt, the options and the grades do not change, only how many are prepared at a time and on which worker.
