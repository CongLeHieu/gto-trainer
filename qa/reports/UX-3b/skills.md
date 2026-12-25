# UX-3b: freezeout as the default for new visitors

`defaultSettings()` is now the GGPoker table as a freezeout. Saved settings (device or account) and the GGPoker site preset are unchanged. Someone who never saved settings gets the new default too. The coordinator picked this while the owner was away; docs/ROADMAP.md had PKO as the decided default, so the owner may want it back (one line in `src/lib/tournament.ts`).

**Checks:** typechecks, unit tests, build, smoke 208/208 (it now chooses PKO in the settings panel first, because later checks are about a PKO).

**QA round skipped:** one default value changes; no solver, screen, option or grading rule does. The freezeout path was already covered by unit tests. `/simplify` and `/security-review`: read by hand on the diff, nothing found.
