# UX-2: checks and decisions

**QA round:** tester, reviewer, poker-critic, performance-engineer, ux-critic (none skipped). No critical finding, 1 major (poker P-1: wrong meaning of the between-fold weights in the opponent grid), fixed. Minor findings fixed unless listed below. Reports are on commit a02d170, before the fixes.

**Skills on the diff**
- `/code-review --fix` (low): no findings.
- `/simplify` (4 cleanup reviews): fixed the duplicated action colours, percent and class helpers, dead `SPEED_LABELS`, one Suspense for all tabs, leftover CSS, no-op store updates when the same hand is selected or painted again.
- `/security-review`: checked by reading the diff directly instead of by sub-tasks, since it holds only UI, static assets and email templates. No HTML injection sink, no new network call, no secret, no schema or auth change. The templates use only Supabase's own `{{ .ConfirmationURL }}`. No finding.

**Deferred (B-73b in docs/BACKLOG.md)**
- D-6 results far down on a phone, D-10 lab legend and layout, D-11 touch drag paint, warmer fold colour.
- From `/simplify`: grid cells as `div` instead of `button` (keyboard and assistive technology need their own test round), merging `hl` / `selected` / `picked`, splitting `cells` of PostflopLab, one inherited text shadow.

**Not done here:** the login email templates are not applied to Supabase (B-75a, needs the owner).
