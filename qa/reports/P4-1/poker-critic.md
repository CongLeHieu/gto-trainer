# Poker-critic — QA round P4-1 (turn + river postflop solver)

(Saved by the orchestrator from the agent's hand-back.)

## Verified correct
- Chance node deals 48 cards, 1/44 per compatible pair, blocked hands get reach 0 (both players) and value 0 (traverser), in cfr and in BR/average evaluation.
- Blocked hands disappear on rivers 6c, Kh, 8s, Ah, 2h (combo counts checked).
- River trees: OOP first, raise count reset, min-raise per street; called turn all-in goes straight to 48 showdowns.
- River bet sizes are % of the current pot (turn pot + turn bets).
- Subgame consistency: river EVs from the turn solve match fresh river solves of the same ranges within 0.01–0.06 bb (0.1–0.5% pot) on 5 rivers.
- Mẫu turn converges to 0.221% pot in 100 iterations (~1.9 s Node). Target 0.3% for turns is in line with practice.
- Nuts bet (43s wheel on Ah, 88 boat on 2h, KK quads on Kh); blocker effect (AK with Ah calls 86% vs 72% on a flush river).
- EV labels and the "bản thử / không phải GTO đầy đủ" copy: no overclaim.

## Findings
- **P-1 (major)**: river bet / raise / all-in labels print `a.to` (chips since the turn start), e.g. after turn bet 6 + call, the river 50% bet shows "Bet 50% · 18 bb" while the call shows "Call 12 bb"; all-in shows 30 instead of 24. Subtract the player's contribution at the street start (x of the nearest chance node on the path, 0 on the turn). Add a test.
- **P-2 (major, content)**: Mẫu turn: OOP checks 100% at the root (single-colour first grid), IP takes 73% of the pot. BB range lacks flatted Kx (KQo, KJo, KJs, KQs); BTN range is too strong with little air. Rebalance ranges, state the line/depth in the copy (e.g. ~36bb, BTN open, BB call, flop K85 check / c-bet 33% / call, turn 2c), check OOP's root mixes.
- **P-3 (minor)**: per-hand EV on a river node is the turn-root EV ("EV gốc turn"), the same on every river. Export each hand's EV at the river root with the street (label "EV đầu river").
- **P-4 (minor)**: Mẫu river (pot 12, stack 18) does not follow from Mẫu turn (check-check would leave stack 30). Make it a continuation or label it as a separate spot.
- **P-5 (minor)**: river nodes don't show the stack left / SPR. Add "· còn X bb (SPR y)" to picker and node headers.
- **P-6 (minor, disclosed)**: same sizes on both streets; keep per-street sizes on the backlog.

## Ideas
Per-street size fields + "no donk"; river-card summary shading at the chance node; hand-category / blocker breakdown on river nodes; line presets from the preflop solver; remaining stack in all-in labels.

Probes: qa/scripts/p41-poker-probe.mts, qa/scripts/p41-blocker-probe.mts.
