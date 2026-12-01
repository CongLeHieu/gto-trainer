---
description: Run the fixer agent on an existing report directory, then re-verify with tester.
argument-hint: "<qa/reports/round-dir>"
---
Launch the `fixer` subagent on the reports in $ARGUMENTS (default: newest directory in `qa/reports/`). Then launch `tester` with report directory `<that dir>/verify/`. Summarize results; do not commit unless asked.
