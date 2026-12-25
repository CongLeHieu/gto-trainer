# Realism 2 (drills, run, lookup, hand import): checks

- First pass by hand on the screens: player ×2 (drills, run), realism-checker (lookup). After the fixes: player (replay.md) and poker-critic (critic.md, every hand of the shipped preflop grid).
- All findings of critic.md and replay.md are fixed, except the ones listed below. The grid listing was rerun after the fixes at 25, 30 and 50bb.
- Skipped agents: performance-engineer (no solver change), ux-critic (the UI has its own thread).
- Open: resteal drill and re-shoves (R-4 in the backlog); cold calls and the value of called pots (R-2: `modelDoubt` holds the drill until then); lookup R-6, R-7, R-9 wait for the Đấu bot threads (round 3).
