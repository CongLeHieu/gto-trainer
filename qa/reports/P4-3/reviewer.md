# P4-3 reviewer

Scope: `git diff origin/main...HEAD` without `solver.wasm`. No critical finding. Probe: `qa/scripts/P4-3/reviewer-probe.mts` (`npx tsx`).
R-1 was run. R-2 to R-4 were traced in the code with the inputs given, not run in a browser.

## R-1 (major, lab only) CONFIRMED: class averages show large "losses" for actions the solver plays correctly
`src/components/PostflopLab.tsx:453-454`, `src/lib/postflop/postflop.ts` `classActionEv`
"So với tốt nhất" compares the class averages of each action, but combos of one class play differently by suit.
Scenario: Kh8h5c2s, pot 6, OOP to act (ranges in the probe), 400 iterations. QJs shows bet 23 % with EV -0.67 against check 0.31, i.e.
"-0.98 bb" (16 % pot, far above the 3 % noise note). JTs: bet 21 %, "-1.51 bb". Per combo, the solver's own mix loses 0.000 bb in both.
Fix: show the table per combo (or per suit group), or weight each action's loss by the combos that take it.

## R-2 (minor) CONFIRMED by trace: "Điền" overwrites edits made while it loads
`src/components/PostflopLab.tsx:156`, `src/components/PostflopFromPreflop.tsx` `fill`
`fill` awaits with the `onSpot` of the render in which it was clicked, so `form.board` is stale.
Scenario: click Điền on a slow connection (grid timeout 8 s, then an on-demand solve), type a new flop: the old flop comes back.
Fix: `setForm((cur) => preflopSpotForm(s, flopText(cur.board)))`.

## R-3 (minor) CONFIRMED by trace: a board typed without spaces is silently replaced
`src/components/PostflopLab.tsx:45-48`
`parseCards` accepts `KsQd2c` (and commas), but `flopText` splits on whitespace only and falls back to the sample flop.
Scenario: board `KsQd2c`, click Điền: the board becomes `Ks 8h 5d`, without a message.
Fix: `parseCards(s).slice(0, 3).map(cardToString).join(' ')`.

## R-4 (minor) CONFIRMED by trace: missing action EVs are not explained
`src/components/PostflopLab.tsx:236, 331`
- River: the "stale" warning is hidden for river solutions, which used to need nothing more from the worker. Now they do.
  Scenario: solve a river, start another solve, stop it: EVs not loaded yet show "–" for good, with no reason or hint to re-solve.
- Any street: `useActionEv` drops the worker's error text, and does not retry while the user stays on the node.
Fix: show the stale note for the river too (EV wording), and return the error from the hook.

## Checked, no finding
- `action_ev` / FFI: the JS view is rebuilt after memory growth, the input is freed in `finally`, bad reach is refused, scaling and NaN hold.
  River call EVs inside a turn tree match brute force with `evaluator.ts` within 1e-5 bb (1,150 hands, mapped river cards included).
- Suit maps: `dealCard` composes inverse(deal map) after the current map, the right direction; the same probe covers one card deep.
  Two cards deep: read only (the branch has a test).
- `oopRaised`: right for SRP, 3-bet and 4-bet pots in both positions; affects only the first street.
- `calledPotChips`: same dead money and live stacks as `terminalStacks`; blinds and antes counted once.
- `raiseReach`: computed after the seat remap, on cached and fresh answers, chipEV and ICM (read only).
- `useActionEv`: cache is per solve (`key={sol.token}`), requests carry the token, and late answers cannot reach another solve.
