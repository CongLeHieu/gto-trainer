//! How often each hand takes the opponent's whole stack (docs/PREFLOP.md §12, scripts/measure-bounty.ts). Stdin: the little-endian f64 input
//! of `pf_new`; arguments: iterations, target exploitability (% of the pot). The spot is solved as given, then the same strategies are
//! valued with "1 for winning the last chips, 0 for anything else". One line per hand: player, cards, weight, equity, share of the time, worth of the
//! spot to the hand (the input's units, 0 for giving up now).
use postflop::game::{Game, Utility};
use postflop::solver::Solver;
use std::io::Read;

fn main() {
    let arg = |i: usize, d: f64| std::env::args().nth(i).and_then(|x| x.parse().ok()).unwrap_or(d);
    let (iterations, target) = (arg(1, 80.0) as u32, arg(2, 0.4));
    let mut bytes = Vec::new();
    std::io::stdin().read_to_end(&mut bytes).unwrap();
    let input: Vec<f64> = bytes.chunks_exact(8).map(|b| f64::from_le_bytes(b.try_into().unwrap())).collect();
    let cfg = postflop::parse_input(&input).unwrap();
    let pot = cfg.pot;
    let mut s = Solver::new(Game::new(cfg).unwrap());
    let mut done = 0;
    while done < iterations {
        s.run(10).unwrap();
        done += 10;
        if s.exploitability() / pot * 100.0 < target {
            break;
        }
    }
    eprintln!("{} iterations, {:.2} % of the pot", done, s.exploitability() / pot * 100.0);
    let worth = [0, 1].map(|t| s.hand_ev_equity(t).0);
    let won = Utility { table: vec![0.0; 2], ends: [0.0, 1.0] };
    s.game.cfg.utility = Some([won.clone(), won]);
    for t in 0..2 {
        let (busts, equity, _) = s.hand_ev_equity(t);
        for (h, w) in s.game.hands[t].weight.iter().enumerate() {
            let (a, b) = s.game.hands[t].cards[h];
            println!("{t} {a} {b} {w} {:.4} {:.4} {:.5}", equity[h], busts[h], worth[t][h]);
        }
    }
}
