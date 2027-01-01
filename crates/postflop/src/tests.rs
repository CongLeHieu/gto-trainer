use crate::game::*;
use crate::solver::Solver;
use crate::*;

fn card(s: &str) -> u8 {
    let r = "23456789TJQKA".find(&s[0..1]).unwrap() as u8;
    let su = "cdhs".find(&s[1..2]).unwrap() as u8;
    (r << 2) | su
}

fn board(s: &str) -> Vec<u8> {
    s.split(' ').map(card).collect()
}

/// Weights 1.0 on every combo of the given pair / two-rank classes (e.g. "KK", "JT").
fn range(classes: &[&str]) -> Vec<f64> {
    let mut w = vec![0.0; NUM_COMBOS];
    for cls in classes {
        let r1 = "23456789TJQKA".find(&cls[0..1]).unwrap() as u8;
        let r2 = "23456789TJQKA".find(&cls[1..2]).unwrap() as u8;
        for s1 in 0..4u8 {
            for s2 in 0..4u8 {
                let (a, b) = ((r1 << 2) | s1, (r2 << 2) | s2);
                if a != b {
                    w[combo_index(a, b)] = 1.0;
                }
            }
        }
    }
    w
}

fn cfg(board_s: &str, oop: &[&str], ip: &[&str], bets: Vec<f64>) -> Config {
    Config {
        pot: 10.0,
        stack: 100.0,
        board: board(board_s),
        streets: std::array::from_fn(|_| StreetSizes { bets: [bets.clone(), bets.clone()], ..Default::default() }),
        allin_threshold: 0.0,
        add_allin: true,
        donk: true,
        oop_raised: false,
        ranges: [range(oop), range(ip)],
        utility: None,
    }
}

/// The same raise sizes for both players on every street.
fn set_raises(c: &mut Config, sizes: Vec<f64>, max_raises: u32) {
    for s in &mut c.streets {
        s.raises = [sizes.clone(), sizes.clone()];
        s.max_raises = max_raises;
    }
}

fn children(g: &Game, node: u32) -> Vec<u32> {
    match g.nodes[node as usize] {
        Node::Decision { edges, .. } => g.actions(edges).iter().map(|e| e.child).collect(),
        Node::Chance { deals, .. } => g.deals(deals).iter().map(|d| d.child).collect(),
        _ => Vec::new(),
    }
}

fn actions(g: &Game, node: u32) -> Vec<(ActionKind, f64)> {
    match g.nodes[node as usize] {
        Node::Decision { edges, .. } => g.actions(edges).iter().map(|e| (e.action.kind, e.action.to)).collect(),
        _ => Vec::new(),
    }
}

/// Classic polarised river: OOP holds only bluff-catchers (QQ), IP holds nuts (KK, a set) and
/// air (JT); one pot-size bet, no raises. Equilibrium: IP bets all KK and bluffs with
/// b/(P+b) = 1/2 as many combos, OOP calls P/(P+b) = 1/2 of the time.
#[test]
fn polarised_toy_game_matches_theory() {
    let mut c = cfg("2c 7d 9h Ks 3c", &["QQ"], &["KK", "JT"], vec![1.0]);
    c.stack = 10.0; // pot-size bet is all-in: no extra all-in branch
    let mut s = Solver::new(Game::new(c).unwrap());
    s.run(2000).unwrap();
    let expl = s.exploitability();
    assert!(expl < 0.1, "exploitability {expl}% pot");
    let g = &s.game;
    // root: OOP; child after check = IP decision
    let ip_node = children(g, 0)[0];
    let strat = s.average_strategy(ip_node as usize);
    let n = g.hands[1].cards.len();
    let (mut kk_bet, mut jt_bet) = (0.0, 0.0);
    for h in 0..n {
        let bet = strat[n + h]; // action 1 = bet
        if g.hands[1].cards[h].0 >> 2 == 11 { kk_bet += bet } else { jt_bet += bet }
    }
    assert_eq!(n, 3 + 16);
    assert!((kk_bet - 3.0).abs() < 0.05, "KK bet combos {kk_bet}");
    assert!((jt_bet - 1.5).abs() < 0.1, "JT bluff combos {jt_bet}");
    // OOP facing the bet: call ~ 50%
    let st = s.average_strategy(children(g, ip_node)[1] as usize);
    let m = g.hands[0].cards.len();
    let call: f64 = (0..m).map(|h| st[m + h]).sum::<f64>() / m as f64;
    assert!((call - 0.5).abs() < 0.05, "call freq {call}");
    // game value for IP: pot * (3 + 16*... ) check via EV sum = pot
    assert!((s.root_ev(0) + s.root_ev(1) - 10.0).abs() < 1e-6);
}

#[test]
fn exploitability_decreases_on_a_real_spot() {
    let mut c = cfg(
        "Ah 8d 5c 2s Kc",
        &["AA", "KK", "88", "55", "AK", "AQ", "AJ", "KQ", "QJ", "JT", "T9", "98", "76", "66", "77"],
        &["AA", "KK", "AK", "AQ", "AT", "KQ", "QQ", "JJ", "TT", "99", "87", "65", "43", "A5", "K8"],
        vec![0.33, 0.75],
    );
    set_raises(&mut c, vec![0.6], 2);
    
    c.allin_threshold = 0.1;
    let mut s = Solver::new(Game::new(c).unwrap());
    s.run(10).unwrap();
    let e10 = s.exploitability();
    s.run(290).unwrap();
    let e300 = s.exploitability();
    assert!(e300 < e10, "{e10} -> {e300}");
    assert!(e300 < 0.5, "exploitability after 300 iterations {e300}% pot");
    assert!((s.root_ev(0) + s.root_ev(1) - 10.0).abs() < 1e-6);
}

#[test]
fn tree_shape_and_allin_merge() {
    // stack 15 into pot 10: a 75% bet (7.5) leaves 7.5 behind, more than 0.1 x 25: kept; a 150%
    // bet (15) is the all-in and merges with it.
    let mut c = cfg("Ah 8d 5c 2s Kc", &["AA"], &["KK"], vec![0.75, 1.5]);
    c.stack = 15.0;
    c.allin_threshold = 0.1;
    let g = Game::new(c).unwrap();
    assert_eq!(actions(&g, 0), vec![(ActionKind::Check, 0.0), (ActionKind::Bet, 7.5), (ActionKind::AllIn, 15.0)]);
}

#[test]
fn oversized_tree_is_rejected_before_allocation() {
    // 8 tiny sizes and 8 raises never reach all-in: the tree explodes and must be refused while it is built.
    let mut c = cfg("Ah 8d 5c 2s Kc", &["AA", "KQ", "JT", "98"], &["KK", "QJ", "T9", "87"], vec![0.01, 0.02, 0.03, 0.04, 0.05, 0.06, 0.07, 0.08]);
    let sizes = c.streets[2].bets[0].clone();
    set_raises(&mut c, sizes, 8);
    c.stack = 1e6;
    assert_eq!(Game::new(c.clone()).err(), Some(GameError::TreeTooLarge));
    let v = encode_input(&c);
    let h = unsafe { pf_new(v.as_ptr(), v.len()) };
    assert!(h.is_null());
    assert_eq!(pf_last_error(), GameError::TreeTooLarge as u32);
}

#[test]
fn card_removal_in_showdown_sums() {
    // OOP: AhKh only; IP: all AK. IP combos holding Ah or Kh are impossible.
    let mut w0 = vec![0.0; NUM_COMBOS];
    w0[combo_index(card("Ah"), card("Kh"))] = 1.0;
    let mut c = cfg("2c 7d 9h 4s 3c", &[], &["AK"], vec![]);
    c.ranges[0] = w0;
    let g = Game::new(c).unwrap();
    assert_eq!(g.compatible_pairs, 9.0); // 16 AK minus 7 that share Ah or Kh
}

#[test]
fn input_roundtrip_and_rejects() {
    let c = cfg("Ah 8d 5c 2s Kc", &["AA"], &["KK"], vec![0.5]);
    let v = encode_input(&c);
    assert_eq!(parse_input(&v).unwrap(), c);
    assert!(parse_input(&v[..20]).is_err());
    let mut bad = v.clone();
    bad[7] = 60.0; // first board card
    assert_eq!(parse_input(&bad).and_then(Game::new).err(), Some(GameError::Board));
    bad[7] = 1.5;
    assert_eq!(parse_input(&bad).err(), Some(GameError::Input));
    let mut dup = c.clone();
    dup.board[1] = dup.board[0];
    assert_eq!(Game::new(dup).err(), Some(GameError::Board));
    let mut empty = c.clone();
    empty.ranges[1] = vec![0.0; NUM_COMBOS];
    assert_eq!(Game::new(empty).err(), Some(GameError::Ranges));
}

#[test]
fn export_layout() {
    let mut s = Solver::new(Game::new(cfg("Ah 8d 5c 2s Kc", &["AA", "QQ"], &["KK", "JJ"], vec![0.5])).unwrap());
    s.run(50).unwrap();
    let v = export(&s);
    assert_eq!(v[0], FORMAT_VERSION);
    assert_eq!(v[1], 50.0);
    let (n0, n1) = (v[6] as usize, v[7] as usize);
    assert_eq!((n0, n1), (3 + 6, 3 + 6));
    assert_eq!(v.len(), 8 + 5 * (n0 + n1));
    // one street = the whole river tree here
    let st = export_street(&s, 0).unwrap();
    assert_eq!((st[0], st[1]), (FORMAT_VERSION, v[5]));
    let mut i = 2;
    for _ in 0..st[1] as usize {
        let (id, kind, nc) = (st[i] as usize, st[i + 1], st[i + 5] as usize);
        let strategy = if kind == 0.0 { s.average_strategy(id) } else { Vec::new() };
        i += 6 + 3 * nc;
        assert_eq!(&st[i..i + strategy.len()], &strategy[..]);
        i += strategy.len();
    }
    assert_eq!(i, st.len());
    assert!(export_street(&s, s.game.nodes.len()).is_none());
}

/// The O(n) sorted sweep with per-card sums must equal the O(n^2) definition.
#[test]
fn showdown_sums_match_brute_force() {
    let c = cfg(
        "Ah 8d 5c 2s Kc",
        &["AA", "KK", "88", "AK", "AQ", "KQ", "QJ", "76", "A5", "55"],
        &["AA", "KK", "AK", "QQ", "JJ", "87", "65", "43", "K8", "A2"],
        vec![0.5],
    );
    let s = Solver::new(Game::new(c).unwrap());
    let g = &s.game;
    for t in 0..2 {
        let o = 1 - t;
        let opp: Vec<f64> = (0..g.hands[o].cards.len()).map(|i| 0.1 + (i % 7) as f64 * 0.13).collect();
        let (w, l) = s.showdown_sums(t, &opp, FULL_BOARD);
        // the solver's f32 single sweep: tie x compatible + win x (w - l)
        let opp32: Vec<f32> = opp.iter().map(|&r| r as f32).collect();
        let mut fast = vec![0.0f32; w.len()];
        crate::solver::showdown(g, t, &opp32, FULL_BOARD, 5.0, 12.0, 0.0, &mut fast);
        for h in 0..g.hands[t].cards.len() {
            let (a, b) = g.hands[t].cards[h];
            let (mut bw, mut bl, mut bt) = (0.0, 0.0, 0.0);
            for (j, &(c1, c2)) in g.hands[o].cards.iter().enumerate() {
                if c1 == a || c1 == b || c2 == a || c2 == b { continue; }
                bt += opp[j];
                if g.hands[o].strength[FULL_BOARD][j] < g.hands[t].strength[FULL_BOARD][h] { bw += opp[j] }
                if g.hands[o].strength[FULL_BOARD][j] > g.hands[t].strength[FULL_BOARD][h] { bl += opp[j] }
            }
            assert!((w[h] - bw).abs() < 1e-9 && (l[h] - bl).abs() < 1e-9);
            assert!((fast[h] as f64 - (5.0 * bt + 12.0 * (bw - bl))).abs() < 1e-3);
        }
    }
}

/// Timing on wide ranges: `cargo test --release -- --ignored --nocapture`.
#[test]
#[ignore]
fn bench_wide_ranges() {
    let all: Vec<f64> = vec![1.0; NUM_COMBOS];
    let mut c = cfg("Ah 8d 5c 2s Kc", &[], &[], vec![0.33, 0.75]);
    c.ranges = [all.iter().enumerate().map(|(i, _)| if i % 2 == 0 { 1.0 } else { 0.0 }).collect(), all.iter().enumerate().map(|(i, _)| if i % 3 != 0 { 1.0 } else { 0.0 }).collect()];
    set_raises(&mut c, vec![0.6], 2);
    
    c.allin_threshold = 0.1;
    c.stack = 40.0;
    let t0 = std::time::Instant::now();
    let mut s = Solver::new(Game::new(c).unwrap());
    println!("nodes {} hands {}/{} buffer {}", s.game.nodes.len(), s.game.hands[0].cards.len(), s.game.hands[1].cards.len(), s.game.buffer_len);
    for k in 0..5 {
        s.run(100).unwrap();
        println!("iter {} expl {:.3}% pot  t={:?}", (k + 1) * 100, s.exploitability(), t0.elapsed());
    }
}

/// QA P4-0 P-1 / R-1: without `add_allin` the tree has only the chosen sizes.
#[test]
fn allin_is_opt_in() {
    let mut c = cfg("Ah 8d 5c 2s Kc", &["AA"], &["KK"], vec![0.5]);
    c.add_allin = false;
    let g = Game::new(c.clone()).unwrap();
    assert_eq!(actions(&g, 0), vec![(ActionKind::Check, 0.0), (ActionKind::Bet, 5.0)]);
    c.add_allin = true;
    let g = Game::new(c).unwrap();
    assert_eq!(actions(&g, 0), vec![(ActionKind::Check, 0.0), (ActionKind::Bet, 5.0), (ActionKind::AllIn, 100.0)]);
}

/// QA P4-0 P-3: a raise is at least the size of the bet it answers.
#[test]
fn raise_respects_min_raise() {
    let mut c = cfg("Ah 8d 5c 2s Kc", &["AA"], &["KK"], vec![1.0]);
    set_raises(&mut c, vec![0.1], 1);
    
    c.add_allin = false;
    let g = Game::new(c).unwrap();
    // OOP bets 10 into 10; IP's 10% raise (to 13) is lifted to the min-raise, 20
    let raise = actions(&g, children(&g, 0)[1])[2];
    assert_eq!(raise.0, ActionKind::Raise);
    assert!((raise.1 - 20.0).abs() < 1e-9, "{raise:?}");
}

// ---- P4-1: turn + river ----

const TURN_OOP: &[&str] = &["AA", "KK", "88", "55", "AK", "AQ", "KQ", "QJ", "JT", "T9", "98", "76", "66", "A5"];
const TURN_IP: &[&str] = &["AA", "KK", "AK", "AQ", "KQ", "QQ", "JJ", "TT", "87", "65", "43", "K8", "A2"];

/// OOP's share of the pot at showdown, by brute force.
fn brute_equity(c: &Config) -> f64 {
    let [win, tie, _] = brute_results(c);
    win + tie / 2.0
}

/// How often OOP wins, ties and loses at showdown, by brute force over compatible pairs and runouts.
fn brute_results(c: &Config) -> [f64; 3] {
    let (mut share, mut pairs) = ([0.0; 3], 0.0);
    let n = c.board.len();
    let mut seven = [0u8; 7];
    seven[..n].copy_from_slice(&c.board);
    for i in 0..NUM_COMBOS {
        for j in 0..NUM_COMBOS {
            let w = c.ranges[0][i] * c.ranges[1][j];
            let ((a, b), (x, y)) = (combo_cards(i), combo_cards(j));
            let cards = [a, b, x, y];
            if w == 0.0 || cards.iter().any(|k| c.board.contains(k)) || a == x || a == y || b == x || b == y {
                continue;
            }
            let free: Vec<u8> = (0..52u8).filter(|r| !c.board.contains(r) && !cards.contains(r)).collect();
            let runouts: Vec<Vec<u8>> = match n {
                4 => free.iter().map(|&r| vec![r]).collect(),
                _ => free.iter().flat_map(|&t| free.iter().filter(move |&&r| r > t).map(move |&r| vec![t, r])).collect(),
            };
            for r in &runouts {
                seven[n..5].copy_from_slice(r);
                (seven[5], seven[6]) = (a, b);
                let s0 = crate::eval::evaluate(&seven);
                (seven[5], seven[6]) = (x, y);
                let s1 = crate::eval::evaluate(&seven);
                share[if s0 > s1 { 0 } else if s0 == s1 { 1 } else { 2 }] += w / runouts.len() as f64;
            }
            pairs += w;
        }
    }
    share.map(|x| x / pairs)
}

/// Without bets (check down) or with no chips behind (all-in on the first street), OOP's EV is its showdown equity
/// times the pot: checks the chance nodes' card removal and probabilities, the suit isomorphism (two-tone and monotone
/// flops) and the runout table against brute force.
#[test]
fn check_down_and_allin_equal_equity() {
    for board in ["Kh 8d 5c 2s", "Kh 8h 5d 5h", "Kh 8d 5c", "Kh 8h 5c", "Kh 8h 5h", "Kh 5c 5d"] {
        let mut c = cfg(board, &["KQ", "88", "JT", "A5"], &["AA", "K8", "76", "QJ"], vec![]);
        c.add_allin = false;
        let eq = brute_equity(&c);
        for stack in [0.0, 50.0] {
            c.stack = stack;
            let mut s = Solver::new(Game::new(c.clone()).unwrap());
            s.run(1).unwrap();
            assert!((s.root_ev(0) - 10.0 * eq).abs() < 1e-6, "{board} stack {stack}: {} vs {}", s.root_ev(0), 10.0 * eq);
            assert!(s.exploitability().abs() < 1e-4);
            // the per-hand equity export, weighted by the compatible pairs, gives the same range equity
            let (ev, hand_eq, root) = s.hand_ev_equity(0);
            assert!((root - s.root_ev(0)).abs() < 1e-9);
            let g = &s.game;
            let compat = g.compat_totals(0, &g.hands[1].weight);
            let mean: f64 = (0..ev.len()).map(|h| g.hands[0].weight[h] * compat[h] * hand_eq[h]).sum::<f64>() / g.compatible_pairs;
            assert!((mean - eq).abs() < 1e-6);
            for h in 0..ev.len() {
                assert!((ev[h] - 10.0 * hand_eq[h]).abs() < 1e-5);
            }
        }
    }
}

#[test]
fn turn_tree_has_a_chance_node_per_line_that_reaches_the_river() {
    let mut c = cfg("Kh 8d 5c 2s", TURN_OOP, TURN_IP, vec![0.5]);
    c.stack = 30.0;
    c.add_allin = false;
    let g = Game::new(c).unwrap();
    let chances: Vec<&Node> = g.nodes.iter().filter(|n| matches!(n, Node::Chance { .. })).collect();
    // turn lines that close the action: check-check, check-bet-call, bet-call
    assert_eq!(chances.len(), 3);
    for n in chances {
        let Node::Chance { deals, .. } = *n else { unreachable!() };
        let deals = g.deals(deals);
        assert_eq!(deals.len(), 48);
        // each river starts with OOP to act, raises reset
        assert!(deals.iter().all(|d| matches!(g.nodes[d.child as usize], Node::Decision { player: 0, .. })));
    }
    // river showdowns use the river card's strengths; hands holding it are not in that river's sorted list
    let kd = card("Kd") as usize;
    assert!(g.hands[0].sorted[kd].iter().all(|&(_, _, h)| !g.hands[0].with_card[kd].contains(&(h as usize))));
    assert_eq!(g.hands[0].sorted[kd].len() + g.hands[0].with_card[kd].len(), g.hands[0].cards.len());
    // an all-in called on the turn is one runout node
    let mut c2 = cfg("Kh 8d 5c 2s", TURN_OOP, TURN_IP, vec![]);
    c2.stack = 30.0;
    let g2 = Game::new(c2).unwrap();
    assert!(g2.nodes.iter().any(|n| matches!(n, Node::Runout { x, slot } if *x == 30.0 && *slot as usize == FULL_BOARD)));
}

#[test]
fn turn_solve_converges() {
    let mut c = cfg("Kh 8d 5c 2s", TURN_OOP, TURN_IP, vec![0.75]);
    c.stack = 25.0;
    set_raises(&mut c, vec![1.0], 1);
    
    c.allin_threshold = 0.1;
    let mut s = Solver::new(Game::new(c).unwrap());
    s.run(10).unwrap();
    let e10 = s.exploitability();
    s.run(190).unwrap();
    let e200 = s.exploitability();
    assert!(e200 < e10 && e200 < 0.5, "{e10} -> {e200}");
    assert!((s.root_ev(0) + s.root_ev(1) - 10.0).abs() < 1e-6);
    // a river street exports only its own nodes
    let chance = s.game.nodes.iter().position(|n| matches!(n, Node::Chance { .. })).unwrap();
    let st = export_street(&s, children(&s.game, chance as u32)[0] as usize).unwrap();
    let turn = export_street(&s, 0).unwrap();
    assert!(st[1] > 0.0 && turn[1] > 0.0);
    assert!(st[1] + turn[1] < s.game.nodes.len() as f64);
}

/// The 5-card river game keeps the solution of the first (f64) river solver. The path to it moved with P4-2 (averages
/// are weighted when the opponent is traversed, subtrees out of reach are skipped), so exploitability is only bounded.
#[test]
fn river_golden_output() {
    let mut c = cfg(
        "Ah 8d 5c 2s Kc",
        &["AA", "KK", "88", "55", "AK", "AQ", "AJ", "KQ", "QJ", "JT", "T9", "98", "76", "66", "77"],
        &["AA", "KK", "AK", "AQ", "AT", "KQ", "QQ", "JJ", "TT", "99", "87", "65", "43", "A5", "K8"],
        vec![0.33, 0.75],
    );
    set_raises(&mut c, vec![0.6], 2);
    
    c.allin_threshold = 0.1;
    let mut s = Solver::new(Game::new(c).unwrap());
    s.run(300).unwrap();
    assert!(s.exploitability() < 0.1, "{}", s.exploitability());
    s.run(300).unwrap();
    // f64 solver (before P4-1): EV OOP 1.853757 after 300 iterations, at 0.056 % pot
    assert!(s.exploitability() < 0.02, "{}", s.exploitability());
    assert!((s.root_ev(0) - 1.853757).abs() < 1e-3, "{}", s.root_ev(0));
}

/// Turn timing: `cargo test --release bench_turn -- --ignored --nocapture`.
#[test]
#[ignore]
fn bench_turn() {
    let wide0 = ["AA", "KK", "QQ", "JJ", "TT", "99", "88", "77", "66", "55", "AK", "AQ", "AJ", "AT", "A9", "A5", "KQ", "KJ", "KT", "K9", "QJ", "QT", "JT", "T9", "98", "87", "76", "65"];
    for (sizes, raises) in [(vec![0.75], 1), (vec![0.33, 0.75], 1), (vec![0.5], 2)] {
        let mut c = cfg("Kh 8d 5c 2s", &wide0, &wide0, sizes.clone());
        c.pot = 12.0;
        c.stack = 40.0;
        set_raises(&mut c, vec![1.0], raises);
        
        c.allin_threshold = 0.1;
        let t0 = std::time::Instant::now();
        let mut s = Solver::new(Game::new(c).unwrap());
        println!("sizes {sizes:?} raises {raises}: nodes {} hands {}/{} buffer {}M", s.game.nodes.len(), s.game.hands[0].cards.len(), s.game.hands[1].cards.len(), s.game.buffer_len as f64 / 1e6);
        for k in 0..4 {
            s.run(25).unwrap();
            println!("  iter {} expl {:.3}% pot  t={:?}", (k + 1) * 25, s.exploitability(), t0.elapsed());
        }
    }
}

/// QA P4-1 R-2: narrow ranges with deep stacks passed the buffer cap with over a million nodes (a 70 MiB export); the
/// node cap refuses them while the tree is built, and the spots the lab is meant for stay well under it.
#[test]
fn node_cap_refuses_huge_narrow_trees() {
    let mut c = cfg("Ks 8h 5d 2c", &["AA"], &["QQ"], vec![0.25, 0.5, 0.75, 1.0]);
    c.stack = 1000.0;
    set_raises(&mut c, vec![0.6, 1.0], 3);
    
    c.allin_threshold = 0.1;
    assert_eq!(Game::new(c).err(), Some(GameError::TreeTooLarge));

    let wide = ["AA", "KK", "QQ", "JJ", "TT", "99", "88", "77", "66", "55", "AK", "AQ", "AJ", "AT", "A9", "A5", "KQ", "KJ", "KT", "K9", "QJ", "QT", "JT", "T9", "98", "87", "76", "65"];
    // 2 sizes, 1 raise, SPR 5 (the largest turn spot of the perf grid) and 3 sizes, 2 raises, SPR 5
    for (sizes, raises) in [(vec![0.33, 0.75], 1), (vec![0.33, 0.75, 1.5], 2)] {
        let mut c = cfg("Ks 8h 5d 2c", &wide, &wide, sizes);
        c.pot = 12.0;
        c.stack = 60.0;
        set_raises(&mut c, vec![1.0], raises);
        
        c.allin_threshold = 0.1;
        let g = Game::new(c).unwrap();
        assert!(g.nodes.len() < MAX_NODES / 4, "{} nodes", g.nodes.len());
    }
}

/// Buffers are allocated lazily (QA P4-1 code review: the worker frees the old solve between create and run).
#[test]
fn solver_buffers_are_allocated_by_the_first_run() {
    let mut s = Solver::new(Game::new(cfg("Ah 8d 5c 2s Kc", &["AA", "QQ"], &["KK", "JJ"], vec![0.5])).unwrap());
    let e0 = s.exploitability(); // uniform strategies, no buffers yet
    assert!(e0.is_finite() && e0 > 0.0);
    assert_eq!(export_street(&s, 0).unwrap()[1] as usize, s.game.nodes.len());
    s.run(0).unwrap();
    s.run(200).unwrap();
    assert!(s.exploitability() < e0);
}

// ---- P4-2: flop ----

const FLOP_OOP: &[&str] = &["88", "KQ", "KJ", "QJ", "JT", "T9", "98", "76", "A5"];
const FLOP_IP: &[&str] = &["AA", "AK", "KQ", "QQ", "87", "65", "A2"];

fn flop_cfg(board_s: &str) -> Config {
    let mut c = cfg(board_s, FLOP_OOP, FLOP_IP, vec![0.75]);
    c.stack = 30.0;
    c.allin_threshold = 0.1;
    c.add_allin = false;
    c.donk = false;
    c
}

/// Suit isomorphism only saves work: breaking the symmetry by a hair (one combo's weight) builds every card's subtree
/// and must give the same solution.
#[test]
fn suit_isomorphism_does_not_change_the_solution() {
    for (board, max_share) in [("Kh 8h 5c", 0.8), ("Kh 8h 5h", 0.5), ("Kh 8h 5c 2s", 1.0), ("Kh 8h 5c 2h", 0.8)] {
        let c = flop_cfg(board);
        let mut plain = c.clone();
        for (a, b) in [("Qh", "Jd"), ("Qd", "Jc"), ("Qc", "Js")] {
            plain.ranges[0][combo_index(card(a), card(b))] = 1.0 - 1e-9;
        }
        let (mut s, mut p) = (Solver::new(Game::new(c).unwrap()), Solver::new(Game::new(plain).unwrap()));
        assert!(s.game.buffer_len as f64 <= max_share * p.game.buffer_len as f64, "{board}: {} of {}", s.game.buffer_len, p.game.buffer_len);
        s.run(20).unwrap();
        p.run(20).unwrap();
        assert!((s.root_ev(0) - p.root_ev(0)).abs() < 2e-3, "{board}: {} vs {}", s.root_ev(0), p.root_ev(0));
        assert!((s.exploitability() - p.exploitability()).abs() < 0.05, "{board}: {} vs {}", s.exploitability(), p.exploitability());
    }
}

#[test]
fn flop_solve_converges() {
    let mut s = Solver::new(Game::new(flop_cfg("Kh 8h 5c")).unwrap());
    s.run(10).unwrap();
    let e10 = s.exploitability();
    s.run(110).unwrap();
    let e = s.exploitability();
    assert!(e < e10 && e < 0.5, "{e10} -> {e}");
    assert!((s.root_ev(0) + s.root_ev(1) - 10.0).abs() < 1e-6);
}

/// Every card not on the board is dealt once, a shared subtree belongs to the first card of its group.
#[test]
fn chance_nodes_deal_every_card_once() {
    let g = Game::new(flop_cfg("Kh 8h 5c")).unwrap();
    for n in &g.nodes {
        let Node::Chance { deals, .. } = *n else { continue };
        let deals = g.deals(deals);
        let mut cards: Vec<u8> = deals.iter().map(|d| d.card).collect();
        cards.sort_unstable();
        cards.dedup();
        assert!(cards.len() == deals.len() && (deals.len() == 49 || deals.len() == 48));
        assert!(deals.windows(2).all(|w| (w[1].perm == 0) == (w[0].child != w[1].child)));
    }
}

/// `last_allin`: the raise that reaches the cap can be answered with an all-in, which only a fold or a call answers.
#[test]
fn last_raise_can_be_answered_with_an_allin() {
    for (last_allin, max_raises) in [(false, 1), (true, 1), (true, 0)] {
        let mut c = cfg("Ks 8s 5d 2c 3h", &["AA"], &["QQ"], vec![0.5]);
        (c.pot, c.stack, c.add_allin) = (6.0, 100.0, false);
        set_raises(&mut c, vec![0.5], max_raises);
        c.streets[2].last_allin = last_allin;
        let g = Game::new(c).unwrap();
        let next = |id: usize, i: usize| match g.nodes[id] { Node::Decision { edges, .. } => g.actions(edges)[i].child as usize, _ => panic!() };
        let kinds = |id: usize| match g.nodes[id] { Node::Decision { edges, .. } => g.actions(edges).iter().map(|e| e.action.kind).collect::<Vec<_>>(), _ => panic!() };
        use crate::game::ActionKind::*;
        let bet = next(0, 1);
        if max_raises == 0 {
            assert_eq!(kinds(bet), [Fold, Call]);
            continue;
        }
        let raise = next(bet, 2);
        assert_eq!(kinds(raise), if last_allin { vec![Fold, Call, AllIn] } else { vec![Fold, Call] });
        if last_allin {
            assert_eq!(kinds(next(raise, 2)), [Fold, Call]);
        }
    }
}

/// `donk = false`: OOP cannot open into the previous street's aggressor, but can after its own bet or a checked street.
#[test]
fn donk_option_limits_only_leads_into_the_aggressor() {
    let mut c = flop_cfg("Kh 8d 5c");
    set_raises(&mut c, vec![1.0], 1);
    c.stack = 200.0;
    let g = Game::new(c).unwrap();
    let kinds = |n: u32| actions(&g, n).into_iter().map(|a| a.0).collect::<Vec<_>>();
    use ActionKind::*;
    assert_eq!(kinds(0), [Check]);
    let ip = children(&g, 0)[0];
    let next = |chance: u32| children(&g, chance)[0];
    // checked through: OOP may probe the turn
    assert_eq!(kinds(next(children(&g, ip)[0])), [Check, Bet]);
    let vs_bet = children(&g, ip)[1];
    assert_eq!(kinds(vs_bet), [Fold, Call, Raise]);
    // called the c-bet: no lead; check-raised and got called: OOP is the aggressor
    assert_eq!(kinds(next(children(&g, vs_bet)[1])), [Check]);
    let vs_raise = children(&g, vs_bet)[2];
    assert_eq!(kinds(next(children(&g, vs_raise)[1])), [Check, Bet]);
    // OOP raised last before the flop: it may bet the flop, but still not into a c-bet it called
    let mut c = g.cfg.clone();
    c.oop_raised = true;
    let g = Game::new(c).unwrap();
    let kinds = |n: u32| actions(&g, n).into_iter().map(|a| a.0).collect::<Vec<_>>();
    assert_eq!(kinds(0), [Check, Bet]);
    let vs_bet = children(&g, children(&g, 0)[0])[1];
    assert_eq!(kinds(children(&g, children(&g, vs_bet)[1])[0]), [Check]);
}

/// Flop timing on a 35bb BTN-vs-BB-like spot: `cargo test --release bench_flop -- --ignored --nocapture`.
#[test]
#[ignore]
fn bench_flop() {
    let wide = ["AA", "KK", "QQ", "JJ", "TT", "99", "88", "77", "66", "55", "AK", "AQ", "AJ", "AT", "A9", "A5", "KQ", "KJ", "KT", "K9", "QJ", "QT", "JT", "T9", "98", "87", "76", "65"];
    for (board, raises) in [("Ks 8h 5d", 0), ("Ks 8s 5d", 0), ("Ks 8s 5d", 1)] {
        let mut c = cfg(board, &wide, &wide, vec![0.66]);
        c.pot = 6.0;
        c.stack = 32.0;
        c.streets[0].bets[1] = vec![0.33];
        set_raises(&mut c, vec![1.0], 0);
        c.streets[0].max_raises = raises;
        c.allin_threshold = 0.1;
        c.add_allin = false;
        c.donk = false;
        let t0 = std::time::Instant::now();
        let mut s = Solver::new(Game::new(c).unwrap());
        println!("{board} raises {raises}: nodes {} hands {}/{} buffer {:.1}M built {:?}", s.game.nodes.len(), s.game.hands[0].cards.len(), s.game.hands[1].cards.len(), s.game.buffer_len as f64 / 1e6, t0.elapsed());
        for k in 0..3 {
            let t0 = std::time::Instant::now();
            s.run(20).unwrap();
            let run = t0.elapsed();
            println!("  iter {} {run:?} expl {:.3}% pot (check {:?})", (k + 1) * 20, s.exploitability(), t0.elapsed() - run);
        }
    }
}

/// The exploitability check runs in f32: compare it with the f64 walk.
#[test]
fn f32_exploitability_matches_f64() {
    use crate::solver::Mode;
    let wide = ["AA", "KK", "QQ", "JJ", "TT", "99", "88", "77", "AK", "AQ", "AJ", "KQ", "KJ", "QJ", "JT", "T9", "98", "87"];
    for board in ["Ks 8h 5d", "Ks 8s 5d 2c", "Ks 8h 5d 2c 7s"] {
        let mut c = cfg(board, &wide, &wide, vec![0.66]);
        c.pot = 6.0;
        c.stack = 32.0;
        set_raises(&mut c, vec![1.0], 0);
        c.add_allin = false;
        let mut s = Solver::new(Game::new(c).unwrap());
        s.run(20).unwrap();
        let f64_walk = ((0..2).map(|t| s.root_value(t, Mode::BestResponse)).sum::<f64>() - 6.0) / 2.0 / 6.0 * 100.0;
        assert!((s.exploitability() - f64_walk).abs() < 1e-3);
    }
}

/// QA P4-2 R-1: i16 strategy sums rounded to nearest froze small entries, so deep flop solves got worse with more
/// iterations (0.70 % pot at 400, 0.88 % at 800 here).
#[test]
fn deep_flop_keeps_converging() {
    let mut c = flop_cfg("Kh 8h 5h");
    (c.pot, c.stack, c.add_allin, c.donk) = (3.0, 60.0, true, true);
    c.ranges = [range(&["88", "KQ"]), range(&["AA", "QQ"])];
    let mut s = Solver::new(Game::new(c).unwrap());
    let e = [400, 400].map(|n| {
        s.run(n).unwrap();
        s.exploitability()
    });
    assert!(e[1] < e[0] && e[1] < 0.1, "{e:?}");
}

// ---- EV of every action at a node ----

/// Weighted mean over the player's hands of `f(hand)`, each hand weighted by the opponent reach it can meet.
fn mean_at_root(s: &Solver, t: usize, f: impl Fn(usize) -> f64) -> f64 {
    let g = &s.game;
    let compat = g.compat_totals(t, &g.hands[1 - t].weight);
    (0..compat.len()).map(|h| g.hands[t].weight[h] * compat[h] * f(h)).sum::<f64>() / g.compatible_pairs
}

/// The best action of every hand at the root is its best response; mixing the actions as the solver does loses no more
/// than the best response gains.
#[test]
fn root_action_ev_is_the_best_response() {
    use crate::solver::Mode;
    for board in ["Kh 8h 5c", "Kh 8h 5c 2s", "Kh 8h 5c 2s 7d"] {
        let mut c = flop_cfg(board);
        c.donk = true;
        let mut s = Solver::new(Game::new(c).unwrap());
        s.run(60).unwrap();
        let ev = s.action_ev(0, &s.game.hands[1].weight).unwrap();
        let n = s.game.hands[0].cards.len();
        let na = ev.len() / n;
        assert_eq!(na, 2);
        let best = mean_at_root(&s, 0, |h| ev[h].max(ev[n + h]));
        assert!((best - s.root_value(0, Mode::BestResponse)).abs() < 1e-4, "{board}");
        let strategy = s.average_strategy(0);
        let mixed = mean_at_root(&s, 0, |h| (0..na).map(|a| strategy[a * n + h] * ev[a * n + h]).sum());
        assert!(mixed <= best + 1e-6 && mixed >= s.root_ev(0) - 1e-4, "{board}: {} <= {mixed} <= {best}", s.root_ev(0));
    }
}

/// Folding is worth 0 at any node, and calling a river bet is worth equity x pot - call, by brute force.
#[test]
fn river_call_ev_matches_the_definition() {
    let mut s = Solver::new(Game::new(cfg("Ah 8d 5c 2s Kc", &["QQ", "KQ", "88", "A5"], &["AA", "KK", "JT", "KQ"], vec![0.5])).unwrap());
    s.run(100).unwrap();
    let g = &s.game;
    let ip = children(g, 0)[0];
    let facing = children(g, ip)[1];
    assert_eq!(actions(g, facing)[..2], [(ActionKind::Fold, 0.0), (ActionKind::Call, 5.0)]);
    let n1 = g.hands[1].cards.len();
    let bets = s.average_strategy(ip as usize)[n1..2 * n1].to_vec();
    let reach: Vec<f64> = bets.iter().zip(&g.hands[1].weight).map(|(b, w)| b * w).collect();
    let ev = s.action_ev(facing as usize, &reach).unwrap();
    // the scale of the reach does not matter
    let tiny: Vec<f64> = reach.iter().map(|r| r * 1e-60).collect();
    let again = s.action_ev(facing as usize, &tiny).unwrap();
    let n0 = g.hands[0].cards.len();
    let score = |(a, b): (u8, u8)| { let mut c = g.cfg.board.clone(); c.extend([a, b]); eval::evaluate(&c) };
    for (h, &(a, b)) in g.hands[0].cards.iter().enumerate() {
        let (mut won, mut all) = (0.0, 0.0);
        for (o, &(x, y)) in g.hands[1].cards.iter().enumerate() {
            if a != x && a != y && b != x && b != y {
                let (mine, theirs) = (score((a, b)), score((x, y)));
                all += reach[o];
                won += reach[o] * if mine > theirs { 1.0 } else if mine == theirs { 0.5 } else { 0.0 };
            }
        }
        assert!(ev[h].abs() < 1e-6, "fold {}", ev[h]);
        assert!((ev[n0 + h] - (won / all * 20.0 - 5.0)).abs() < 1e-4, "call {} vs {}", ev[n0 + h], won / all * 20.0 - 5.0);
        assert!((ev[n0 + h] - again[n0 + h]).abs() < 1e-4);
    }
}

#[test]
fn action_ev_rejects_what_it_cannot_value() {
    let mut s = Solver::new(Game::new(cfg("Ah 8d 5c 2s Kc", &["QQ", "AK"], &["QQ", "77"], vec![0.5])).unwrap());
    s.run(10).unwrap();
    let n1 = s.game.hands[1].cards.len();
    let fold = s.game.nodes.iter().position(|n| matches!(n, Node::Fold { .. })).unwrap();
    let ones = vec![1.0; n1];
    assert!(s.action_ev(fold, &ones).is_none());
    assert!(s.action_ev(s.game.nodes.len(), &ones).is_none());
    assert!(s.action_ev(0, &ones[1..]).is_none());
    assert!(s.action_ev(0, &vec![f64::NAN; n1]).is_none());
    assert!(s.action_ev(0, &vec![0.0; n1]).unwrap().iter().all(|v| v.is_nan()));
    // the opponent only holds QcQd: hands with one of those queens have nothing to play against
    let only: Vec<f64> = s.game.hands[1].cards.iter().map(|&c| (c == (card("Qc"), card("Qd"))) as u8 as f64).collect();
    let ev = s.action_ev(0, &only).unwrap();
    for (h, &(a, b)) in s.game.hands[0].cards.iter().enumerate() {
        let blocked = [a, b].iter().any(|c| [card("Qc"), card("Qd")].contains(c));
        assert_eq!(ev[h].is_nan(), blocked);
    }
}

/// The suits exported with a chance card map the card its subtree was solved for onto it.
#[test]
fn exported_suits_map_the_solved_card() {
    let mut s = Solver::new(Game::new(flop_cfg("Kh 8h 5c")).unwrap());
    s.run(1).unwrap();
    let chance = s.game.nodes.iter().position(|n| matches!(n, Node::Chance { .. })).unwrap();
    let v = export_street(&s, chance).unwrap();
    let mut solved = 0;
    let mut moved = 0;
    for d in v[8..8 + 3 * 49].chunks(3) {
        let (c, suits) = (d[0] as u32, d[2] as u32);
        let map = |c: u32| (c & !3) | (suits >> (2 * (c & 3)) & 3);
        if suits == 228 { solved = c } else { moved += 1 }
        assert_eq!(map(solved), c);
        // a symmetry of the spot keeps the board
        let mut b: Vec<u32> = s.game.cfg.board.iter().map(|&c| map(c as u32)).collect();
        b.sort_unstable();
        let mut board: Vec<u32> = s.game.cfg.board.iter().map(|&c| c as u32).collect();
        board.sort_unstable();
        assert_eq!(b, board);
    }
    assert_eq!(moved, 13);
}

// ---- skewed strategies (T-11b) ----

const NO_SKEW: [f64; 30] = [0.0; 30];
/// Every kind of change at once, a different one on each street.
const MESSY: [f64; 30] = [
    0.4, 0.5, 0.3, 0.2, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.4, 0.6, 0.0, 0.5, 0.2, 0.0, 0.0, 0.5, 0.9, 0.3, 0.5, 0.6, 0.0, 0.0, 0.0, 0.6, 0.85, 0.0, 0.0, 0.2,
];

#[test]
fn skew_moves_probability_and_keeps_the_sum() {
    use crate::skew::{apply, Skew};
    let k = Skew::parse(0, &MESSY).unwrap().streets[0];
    // hands: weak, strong
    let mut s = vec![0.8, 0.1, 0.2, 0.2, 0.0, 0.7];
    apply(&k, &[ActionKind::Fold, ActionKind::Call, ActionKind::Raise], &[0.2, 0.9], 0.3, &mut s);
    let want = [0.8 * 0.5, 0.1 * 0.8, 0.2 + 0.16, 0.2 + 0.02, 0.24, 0.7];
    s.iter().zip(want).for_each(|(a, b)| assert!((a - b).abs() < 1e-6, "{s:?}"));
    // the middle bet takes the bluffs
    let mut s = vec![1.0, 0.0, 0.0, 0.0];
    apply(&k, &[ActionKind::Check, ActionKind::Bet, ActionKind::Bet, ActionKind::Bet], &[0.2], 0.0, &mut s);
    assert_eq!(s, [0.5, 0.0, 0.5, 0.0]);
    // too little equity for the price: no extra calls; a passive street turns weak bets into checks
    let turn = Skew::parse(0, &MESSY).unwrap().streets[1];
    let mut s = vec![1.0, 1.0, 0.0, 0.0];
    apply(&turn, &[ActionKind::Fold, ActionKind::Call], &[0.3, 0.5], 0.4, &mut s);
    assert_eq!(s, [1.0, 0.5, 0.0, 0.5]);
    let mut s = vec![0.0, 0.0, 1.0, 1.0];
    apply(&turn, &[ActionKind::Check, ActionKind::Bet], &[0.3, 0.5], 0.0, &mut s);
    s.iter().zip([0.3, 0.0, 0.7, 1.0]).for_each(|(a, b)| assert!((a - b).abs() < 1e-6, "{s:?}"));
    assert!(Skew::parse(2, &MESSY).is_none() && Skew::parse(0, &MESSY[1..]).is_none());
    let mut bad = MESSY;
    bad[2] = 0.9; // with the 0.2 of the calls: more than every fold
    assert!(Skew::parse(0, &bad).is_none());
}

/// No change gives the plain values; a flawed opponent never earns a best response less than the equilibrium does.
#[test]
fn best_response_to_a_skewed_opponent() {
    use crate::skew::Skew;
    for board in ["Kh 8h 5c", "Kh 8h 5c 2s", "Kh 8h 5c 2s 7d"] {
        let mut c = flop_cfg(board);
        c.donk = true;
        let mut s = Solver::new(Game::new(c).unwrap());
        s.run(150).unwrap();
        let reach = s.game.hands[1].weight.clone();
        let n = s.game.hands[0].cards.len();
        let plain = s.action_ev(0, &reach).unwrap();
        s.set_skew(Skew::parse(1, &NO_SKEW));
        assert_eq!(s.action_ev(0, &reach).unwrap(), plain);
        s.set_skew(Skew::parse(1, &MESSY));
        let skewed = s.action_ev(0, &reach).unwrap();
        let best = |ev: &[f64]| mean_at_root(&s, 0, |h| ev[h].max(ev[n + h]));
        assert!(best(&skewed) > best(&plain) + 0.01, "{board}: {} vs {}", best(&skewed), best(&plain));
        // the skew is on the other player: the opponent's own decisions are valued as before
        s.set_skew(Skew::parse(0, &MESSY));
        assert_eq!(s.action_ev(0, &reach).unwrap(), plain);
        s.set_skew(None);
        assert_eq!(s.action_ev(0, &reach).unwrap(), plain);
        if let Some(turn) = s.game.nodes.iter().position(|n| matches!(n, Node::Chance { .. })) {
            let Node::Chance { deals, .. } = s.game.nodes[turn] else { unreachable!() };
            let below = s.game.deals(deals)[0].child as usize;
            s.set_skew(Skew::parse(1, &MESSY));
            assert!(s.action_ev(below, &vec![1.0; s.game.hands[1].cards.len()]).is_none());
        }
    }
}

/// The equities on the turn and river of a flop game are the root equities of the games that start there.
#[test]
fn street_equities_match_the_later_game() {
    let flop = Solver::new(Game::new(flop_cfg("Kh 8h 5c")).unwrap());
    let all = flop.street_equity(1);
    for dealt in ["2s", "2s 7d"] {
        let s = Solver::new(Game::new(flop_cfg(&format!("Kh 8h 5c {dealt}"))).unwrap());
        let later = s.street_equity(1).root;
        let cards = board(dealt);
        let mine = if cards.len() == 1 { &all.turn[cards[0] as usize] } else { &all.river[crate::game::combo_index(cards[0], cards[1])] };
        let h0 = &flop.game.hands[1].cards;
        for (c, e) in s.game.hands[1].cards.iter().zip(&later) {
            let h = h0.iter().position(|x| x == c).unwrap();
            assert!((mine[h] - e).abs() < 5e-3, "{dealt}: {} vs {e}", mine[h]);
        }
    }
}

// ---- Results that are not worth their chips (ICM, bounties) ----

/// A table for the results -stack..pot + stack of `c`.
fn worth(c: &Config, n: usize, f: impl Fn(f64) -> f64, ends: [f64; 2]) -> Utility {
    Utility { table: (0..n).map(|i| f((c.pot + 2.0 * c.stack) * i as f64 / (n - 1) as f64 - c.stack)).collect(), ends }
}

/// Every result worth its chips: the same solution as without a table.
#[test]
fn a_straight_utility_changes_nothing() {
    for board in ["Kh 8h 5c", "Kh 8h 5c 2s", "Kh 8h 5c 2s 7d"] {
        let plain = flop_cfg(board);
        let mut c = plain.clone();
        let u = worth(&c, 5, |x| x, [-c.stack, c.pot + c.stack]);
        c.utility = Some([u.clone(), u]);
        let [a, b] = [plain, c].map(|c| {
            let mut s = Solver::new(Game::new(c).unwrap());
            s.run(40).unwrap();
            s
        });
        assert!((a.root_ev(0) - b.root_ev(0)).abs() < 1e-3, "{board}");
        assert!((a.exploitability() - b.exploitability()).abs() < 1e-3, "{board}: {} {}", a.exploitability(), b.exploitability());
    }
}

/// Checked down or all-in from the start: a win, a tie and a loss are each worth what the table says, before every street.
#[test]
fn utility_of_wins_ties_and_losses() {
    use crate::solver::Mode;
    for board in ["Kh Kd 5c 5s", "Kh 8d 5c", "Kh Qh Jh", "Ah Kd Qc Js Ts"] {
        let mut c = cfg(board, &["KQ", "88", "JT", "A5"], &["AA", "K8", "76", "AQ"], vec![]);
        c.add_allin = false;
        let [win, tie, lose] = if c.board.len() == 5 { [0.0, 1.0, 0.0] } else { brute_results(&c) };
        assert!(tie > 0.0);
        for stack in [0.0, 50.0] {
            c.stack = stack;
            let bounty = if stack == 0.0 { 3.0 } else { 0.0 };
            let f = |x: f64| (x + 60.0).sqrt() * 4.0;
            let u = worth(&c, 801, f, [f(-stack) - bounty, f(c.pot + stack) + bounty]);
            c.utility = Some([u.clone(), u]);
            let mut s = Solver::new(Game::new(c.clone()).unwrap());
            s.run(1).unwrap();
            let want = win * (f(10.0) + bounty) + tie * f(5.0) + lose * (f(0.0) - bounty);
            assert!((s.root_ev(0) - want).abs() < 1e-4, "{board} {stack}: {} {want}", s.root_ev(0));
            assert!((s.root_f32(0, true) - want).abs() < 1e-3);
            assert!((s.root_value(0, Mode::BestResponse) - want).abs() < 1e-4);
            assert!(s.exploitability().abs() < 1e-2);
        }
    }
}

/// With losses that hurt more than wins help, the solve converges, the f32 and f64 walks agree, folding is worth 0 and bluff-catchers fold more.
#[test]
fn risk_makes_the_caller_fold_more() {
    use crate::solver::Mode;
    let fold = |risky: bool| {
        let mut c = cfg("Ah 8d 5c 2s Kc", &["QQ"], &["AA", "JT"], vec![1.0]);
        c.add_allin = false;
        c.stack = 10.0;
        if risky {
            let u = worth(&c, 65, |x| if x < 0.0 { 1.5 * x } else { x }, [-15.0, 20.0]);
            c.utility = Some([u.clone(), u]);
        }
        let mut s = Solver::new(Game::new(c).unwrap());
        s.run(2000).unwrap();
        assert!(s.exploitability() < 0.3, "{}", s.exploitability());
        for average in [false, true] {
            let mode = if average { Mode::Average } else { Mode::BestResponse };
            assert!((s.root_f32(1, average) - s.root_value(1, mode)).abs() < 1e-3);
        }
        let g = &s.game;
        let facing = children(g, children(g, 0)[0])[1];
        let ev = s.action_ev(facing as usize, &g.hands[1].weight).unwrap();
        assert!(ev[..g.hands[0].cards.len()].iter().all(|v| v.abs() < 1e-4));
        s.average_strategy(facing as usize)[0]
    };
    // pot 10, bet 10: the bettor is indifferent at half the calls; losing the bet is worth 15, so a bluff needs 15 / 25 folds
    let (chips, risk) = (fold(false), fold(true));
    assert!((chips - 0.5).abs() < 0.03 && (risk - 0.6).abs() < 0.03, "{chips} {risk}");
}
