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
        bet_sizes: [bets.clone(), bets],
        raise_sizes: [vec![], vec![]],
        allin_threshold: 0.0,
        max_raises: 0,
        add_allin: true,
        ranges: [range(oop), range(ip)],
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
    s.run(2000);
    let expl = s.exploitability();
    assert!(expl < 0.1, "exploitability {expl}% pot");
    let g = &s.game;
    // root: OOP; child after check = IP decision
    let ip_node = match &g.nodes[0] {
        Node::Decision { children, .. } => children[0],
        _ => unreachable!(),
    };
    let strat = s.average_strategy(ip_node);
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
    let facing = match &g.nodes[ip_node] { Node::Decision { children, .. } => children[1], _ => unreachable!() };
    let st = s.average_strategy(facing);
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
    c.raise_sizes = [vec![0.6], vec![0.6]];
    c.max_raises = 2;
    c.allin_threshold = 0.1;
    let mut s = Solver::new(Game::new(c).unwrap());
    s.run(10);
    let e10 = s.exploitability();
    s.run(290);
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
    match &g.nodes[0] {
        Node::Decision { actions, .. } => {
            let kinds: Vec<ActionKind> = actions.iter().map(|a| a.kind).collect();
            assert_eq!(kinds, vec![ActionKind::Check, ActionKind::Bet, ActionKind::AllIn]);
            assert!((actions[1].to - 7.5).abs() < 1e-9 && (actions[2].to - 15.0).abs() < 1e-9);
        }
        _ => unreachable!(),
    }
}

#[test]
fn oversized_tree_is_rejected_before_allocation() {
    // 8 tiny sizes and 8 raises never reach all-in: the tree explodes and must be refused while it is built.
    let mut c = cfg("Ah 8d 5c 2s Kc", &["AA", "KQ", "JT", "98"], &["KK", "QJ", "T9", "87"], vec![0.01, 0.02, 0.03, 0.04, 0.05, 0.06, 0.07, 0.08]);
    c.raise_sizes = [c.bet_sizes[0].clone(), c.bet_sizes[0].clone()];
    c.max_raises = 8;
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
    bad[6] = 60.0; // first board card
    assert_eq!(parse_input(&bad).and_then(Game::new).err(), Some(GameError::Board));
    bad[6] = 1.5;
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
    s.run(50);
    let v = export(&s);
    assert_eq!(v[0], FORMAT_VERSION);
    assert_eq!(v[1], 50.0);
    let (n0, n1) = (v[6] as usize, v[7] as usize);
    assert_eq!((n0, n1), (3 + 6, 3 + 6));
    // walk nodes to the end
    let mut i = 8 + 5 * (n0 + n1);
    for _ in 0..v[5] as usize {
        let (ty, p, na) = (v[i], v[i + 1] as usize, v[i + 4] as usize);
        i += 5 + 3 * na;
        if ty == 0.0 {
            i += na * if p == 0 { n0 } else { n1 };
        }
    }
    assert_eq!(i, v.len());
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
        let (w, l, total) = s.showdown_sums(t, &opp);
        for h in 0..g.hands[t].cards.len() {
            let (a, b) = g.hands[t].cards[h];
            let (mut bw, mut bl, mut bt) = (0.0, 0.0, 0.0);
            for (j, &(c1, c2)) in g.hands[o].cards.iter().enumerate() {
                if c1 == a || c1 == b || c2 == a || c2 == b { continue; }
                bt += opp[j];
                if g.hands[o].strength[j] < g.hands[t].strength[h] { bw += opp[j] }
                if g.hands[o].strength[j] > g.hands[t].strength[h] { bl += opp[j] }
            }
            assert!((w[h] - bw).abs() < 1e-9 && (l[h] - bl).abs() < 1e-9 && (total[h] - bt).abs() < 1e-9);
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
    c.raise_sizes = [vec![0.6], vec![0.6]];
    c.max_raises = 2;
    c.allin_threshold = 0.1;
    c.stack = 40.0;
    let t0 = std::time::Instant::now();
    let mut s = Solver::new(Game::new(c).unwrap());
    println!("nodes {} hands {}/{} buffer {}", s.game.nodes.len(), s.game.hands[0].cards.len(), s.game.hands[1].cards.len(), s.game.buffer_len);
    for k in 0..5 {
        s.run(100);
        println!("iter {} expl {:.3}% pot  t={:?}", (k + 1) * 100, s.exploitability(), t0.elapsed());
    }
}

fn root_actions(g: &Game) -> Vec<(ActionKind, f64)> {
    match &g.nodes[0] {
        Node::Decision { actions, .. } => actions.iter().map(|a| (a.kind, a.to)).collect(),
        _ => unreachable!(),
    }
}

/// QA P4-0 P-1 / R-1: without `add_allin` the tree has only the chosen sizes.
#[test]
fn allin_is_opt_in() {
    let mut c = cfg("Ah 8d 5c 2s Kc", &["AA"], &["KK"], vec![0.5]);
    c.add_allin = false;
    let g = Game::new(c.clone()).unwrap();
    assert_eq!(root_actions(&g), vec![(ActionKind::Check, 0.0), (ActionKind::Bet, 5.0)]);
    c.add_allin = true;
    let g = Game::new(c).unwrap();
    assert_eq!(root_actions(&g), vec![(ActionKind::Check, 0.0), (ActionKind::Bet, 5.0), (ActionKind::AllIn, 100.0)]);
}

/// QA P4-0 P-3: a raise is at least the size of the bet it answers.
#[test]
fn raise_respects_min_raise() {
    let mut c = cfg("Ah 8d 5c 2s Kc", &["AA"], &["KK"], vec![1.0]);
    c.raise_sizes = [vec![0.1], vec![0.1]];
    c.max_raises = 1;
    c.add_allin = false;
    let g = Game::new(c).unwrap();
    // OOP bets 10 into 10; IP's 10% raise (to 13) is lifted to the min-raise, 20
    let bet = match &g.nodes[0] { Node::Decision { children, .. } => children[1], _ => unreachable!() };
    match &g.nodes[bet] {
        Node::Decision { actions, .. } => {
            assert_eq!(actions[2].kind, ActionKind::Raise);
            assert!((actions[2].to - 20.0).abs() < 1e-9, "{:?}", actions);
        }
        _ => unreachable!(),
    }
}
