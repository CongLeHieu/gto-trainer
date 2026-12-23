// P4-1 reviewer probe: tree size / node count / export size vs MAX_BUFFER_LEN for UI-reachable configs.
use postflop::game::*;
use postflop::solver::Solver;
use std::time::Instant;

fn card(s: &str) -> u8 {
    let r = "23456789TJQKA".find(&s[0..1]).unwrap() as u8;
    let su = "cdhs".find(&s[1..2]).unwrap() as u8;
    (r << 2) | su
}
fn range(classes: &[&str]) -> Vec<f64> {
    let mut w = vec![0.0; NUM_COMBOS];
    for cls in classes {
        let r1 = "23456789TJQKA".find(&cls[0..1]).unwrap() as u8;
        let r2 = "23456789TJQKA".find(&cls[1..2]).unwrap() as u8;
        for s1 in 0..4u8 { for s2 in 0..4u8 {
            let (a, b) = ((r1 << 2) | s1, (r2 << 2) | s2);
            if a != b { w[combo_index(a, b)] = 1.0; }
        }}
    }
    w
}

fn main() {
    let board: Vec<u8> = "Ks 8h 5d 2c".split(' ').map(card).collect();
    let cases: Vec<(&str, Vec<&str>, Vec<&str>, f64, Vec<f64>, Vec<f64>, u32)> = vec![
        ("tiny AA vs QQ, UI max (4 bets, 4 raises, cap 4, stack 1000)", vec!["AA"], vec!["QQ"], 1000.0, vec![0.25,0.5,0.75,1.0], vec![0.5,1.0,1.5,2.0], 4),
        ("tiny AA vs QQ, 4 bets, 2 raises, cap 3, stack 1000", vec!["AA"], vec!["QQ"], 1000.0, vec![0.25,0.5,0.75,1.0], vec![0.6,1.0], 3),
        ("tiny AA vs QQ, 3 bets, 3 raises, cap 3, stack 1000", vec!["AA"], vec!["QQ"], 1000.0, vec![0.33,0.75,1.5], vec![0.6,1.0,2.0], 3),
        ("tiny AA vs QQ, 3 bets, 2 raises, cap 2, stack 300", vec!["AA"], vec!["QQ"], 300.0, vec![0.33,0.75,1.5], vec![0.6,1.0], 2),
        ("tiny AA vs QQ, 2 bets, 1 raise, cap 3, stack 200", vec!["AA"], vec!["QQ"], 200.0, vec![0.33,0.75], vec![1.0], 3),
    ];
    for (name, o, i, stack, bets, raises, cap) in cases {
        let c = Config { pot: 10.0, stack, board: board.clone(), bet_sizes: [bets.clone(), bets.clone()], raise_sizes: [raises.clone(), raises.clone()],
            allin_threshold: 0.1, max_raises: cap, add_allin: true, ranges: [range(&o), range(&i)] };
        let t0 = Instant::now();
        match Game::new(c) {
            Err(e) => println!("{name}: Err {e:?} after {:?}", t0.elapsed()),
            Ok(g) => {
                let dec = g.nodes.iter().filter(|n| matches!(n, Node::Decision{..})).count();
                let edges: usize = g.nodes.iter().map(|n| match n { Node::Decision{children,..} | Node::Chance{children,..} => children.len(), _ => 0 }).sum();
                let export_len = 8 + 5 * (g.hands[0].cards.len() + g.hands[1].cards.len()) + 5 * g.nodes.len() + 3 * edges;
                println!("{name}: hands {}/{} nodes {} decisions {} buffer {} ({:.1}M) export f64 {} ({:.0} MiB) sizeof(Node) {} build {:?}",
                    g.hands[0].cards.len(), g.hands[1].cards.len(), g.nodes.len(), dec, g.buffer_len, g.buffer_len as f64/1e6,
                    export_len, export_len as f64 * 8.0 / 1048576.0, std::mem::size_of::<Node>(), t0.elapsed());
                let mut s = Solver::new(g);
                let t1 = Instant::now();
                s.run(1);
                println!("   1 iteration {:?}", t1.elapsed());
                let t2 = Instant::now();
                let e = s.exploitability();
                println!("   exploitability {e:.3} in {:?}", t2.elapsed());
            }
        }
    }
}
