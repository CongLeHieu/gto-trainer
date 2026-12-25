# QA: donk bets, flop sizes, all-ins, bots limp (one PR)
- **code-review** (medium, whole diff): 5 findings; 4 fixed (raise bigger than the stack at 12.5-14bb heads-up, format tests, smoke test after a limp, donk checks counted as bluff evidence), seeds of play-hand.test.ts chosen again on the new flops.
- **poker-critic**: poker-critic.md. No finding needs new solves. P-1..P-4 answered with help texts and a review note; P-5 (raise that leaves 1/4 of the stack next to an all-in) left for the next flop rebuild.
- **Skipped agents**: ux-critic (no new layout: the same buttons and texts, checked by screenshots at 1280 and 390 px with `qa/scripts/play-donk.cjs`); performance-engineer (live turn solve measured with the widest ranges: 1-4 s, limit 12 s); reviewer (code-review above); tester (full test suite, build and browser scripts run by the author).
- **security-review**: whole diff (solver math, static files, React text, QA scripts): no new inputs, network calls, HTML injection or secrets. No findings.
- **simplify**: rareChoice uses isGood; nothing else worth changing.
- **Quality** (`play-bot-quality.mts`, 4 kinds of player, 100 s each): the GTO bot has no choice losing over 10 % pot on btn40, co30, sb25, btn20 and heads-up at 38.5, 28 and 21bb; the flawed bots lose where their flaw says.
- **Tests**: full suite, then the 3 failures (two depended on old deals, one played whole hands after a limp) fixed and run again; smoke 208/208, play-donk and play-bot pass.
