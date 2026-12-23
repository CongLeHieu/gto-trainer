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
    s.run(50);
    let v = export(&s);
    assert_eq!(v[0], FORMAT_VERSION);
    assert_eq!(v[1], 50.0);
    let (n0, n1) = (v[6] as usize, v[7] as usize);
    assert_eq!((n0, n1), (3 + 6, 3 + 6));
    // walk nodes to the end
    let mut i = 8 + 5 * (n0 + n1);
    for _ in 0..v[5] as usize {
        i += 5 + 3 * v[i + 4] as usize;
    }
    assert_eq!(i, v.len());
    // one street = the whole river tree here: every decision node, with its [action][hand] block
    let st = export_street(&s, 0).unwrap();
    let decisions = s.game.nodes.iter().filter(|n| matches!(n, Node::Decision { .. })).count();
    assert_eq!((st[0], st[1] as usize), (FORMAT_VERSION, decisions));
    let mut i = 2;
    for _ in 0..decisions {
        let id = st[i] as usize;
        assert_eq!(&st[i + 2..i + 2 + st[i + 1] as usize], &s.average_strategy(id)[..]);
        i += 2 + st[i + 1] as usize;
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
        let (w, l, total) = s.showdown_sums(t, &opp, FULL_BOARD);
        for h in 0..g.hands[t].cards.len() {
            let (a, b) = g.hands[t].cards[h];
            let (mut bw, mut bl, mut bt) = (0.0, 0.0, 0.0);
            for (j, &(c1, c2)) in g.hands[o].cards.iter().enumerate() {
                if c1 == a || c1 == b || c2 == a || c2 == b { continue; }
                bt += opp[j];
                if g.hands[o].strength[FULL_BOARD][j] < g.hands[t].strength[FULL_BOARD][h] { bw += opp[j] }
                if g.hands[o].strength[FULL_BOARD][j] > g.hands[t].strength[FULL_BOARD][h] { bl += opp[j] }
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

// ---- P4-1: turn + river ----

const TURN_OOP: &[&str] = &["AA", "KK", "88", "55", "AK", "AQ", "KQ", "QJ", "JT", "T9", "98", "76", "66", "A5"];
const TURN_IP: &[&str] = &["AA", "KK", "AK", "AQ", "KQ", "QQ", "JJ", "TT", "87", "65", "43", "K8", "A2"];

/// OOP's share of the pot at showdown, by brute force over compatible pairs and river cards.
fn brute_equity(c: &Config) -> f64 {
    let (mut share, mut pairs) = (0.0, 0.0);
    let mut seven = [0u8; 7];
    seven[..4].copy_from_slice(&c.board);
    for i in 0..NUM_COMBOS {
        for j in 0..NUM_COMBOS {
            let w = c.ranges[0][i] * c.ranges[1][j];
            let ((a, b), (x, y)) = (combo_cards(i), combo_cards(j));
            let cards = [a, b, x, y];
            if w == 0.0 || cards.iter().any(|k| c.board.contains(k)) || a == x || a == y || b == x || b == y {
                continue;
            }
            for r in (0..52u8).filter(|r| !c.board.contains(r) && !cards.contains(r)) {
                seven[4] = r;
                (seven[5], seven[6]) = (a, b);
                let s0 = crate::eval::evaluate(&seven);
                (seven[5], seven[6]) = (x, y);
                let s1 = crate::eval::evaluate(&seven);
                share += w / 44.0 * if s0 > s1 { 1.0 } else if s0 == s1 { 0.5 } else { 0.0 };
            }
            pairs += w;
        }
    }
    share / pairs
}

/// Without bets (check down) or with no chips behind (all-in on the turn), OOP's EV is its showdown equity times the
/// pot: checks the chance node's card removal and 1/44 weighting against brute force.
#[test]
fn turn_check_down_and_allin_equal_equity() {
    for stack in [0.0, 50.0] {
        let mut c = cfg("Kh 8d 5c 2s", TURN_OOP, TURN_IP, vec![]);
        c.add_allin = false;
        c.stack = stack;
        let eq = brute_equity(&c);
        let mut s = Solver::new(Game::new(c).unwrap());
        s.run(1);
        assert!((s.root_ev(0) - 10.0 * eq).abs() < 1e-9, "stack {stack}: {} vs {}", s.root_ev(0), 10.0 * eq);
        assert!(s.exploitability().abs() < 1e-9);
        // the per-hand equity export, weighted by the compatible pairs, gives the same range equity
        let (ev, hand_eq, root) = s.hand_ev_equity(0);
        assert!((root - s.root_ev(0)).abs() < 1e-9);
        let g = &s.game;
        let compat = g.compat_totals(0, &g.hands[1].weight);
        let mean: f64 = (0..ev.len()).map(|h| g.hands[0].weight[h] * compat[h] * hand_eq[h]).sum::<f64>() / g.compatible_pairs;
        assert!((mean - eq).abs() < 1e-9);
        for h in 0..ev.len() {
            assert!((ev[h] - 10.0 * hand_eq[h]).abs() < 1e-9);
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
        let Node::Chance { cards, children, x } = n else { unreachable!() };
        assert_eq!(cards.len(), 48);
        assert_eq!(x[0], x[1]);
        // each river starts with OOP to act, raises reset
        assert!(children.iter().all(|&ch| matches!(g.nodes[ch], Node::Decision { player: 0, .. })));
    }
    // river showdowns use the river card's strengths; hands holding it are not in that river's order
    let kd = card("Kd") as usize;
    assert!(g.hands[0].order[kd].iter().all(|&h| g.hands[0].cards[h].0 as usize != kd && g.hands[0].cards[h].1 as usize != kd));
    assert_eq!(g.hands[0].order[kd].len() + g.hands[0].with_card[kd].len(), g.hands[0].cards.len());
    // an all-in called on the turn goes straight to showdowns
    let mut c2 = cfg("Kh 8d 5c 2s", TURN_OOP, TURN_IP, vec![]);
    c2.stack = 30.0;
    let g2 = Game::new(c2).unwrap();
    let allin_call = g2.nodes.iter().find_map(|n| match n {
        Node::Chance { x, children, .. } if x[0] == 30.0 => Some(children.clone()),
        _ => None,
    });
    assert!(allin_call.unwrap().iter().all(|&ch| matches!(g2.nodes[ch], Node::Showdown { .. })));
}

#[test]
fn turn_solve_converges() {
    let mut c = cfg("Kh 8d 5c 2s", TURN_OOP, TURN_IP, vec![0.75]);
    c.stack = 25.0;
    c.raise_sizes = [vec![1.0], vec![1.0]];
    c.max_raises = 1;
    c.allin_threshold = 0.1;
    let mut s = Solver::new(Game::new(c).unwrap());
    s.run(10);
    let e10 = s.exploitability();
    s.run(190);
    let e200 = s.exploitability();
    assert!(e200 < e10 && e200 < 0.5, "{e10} -> {e200}");
    assert!((s.root_ev(0) + s.root_ev(1) - 10.0).abs() < 1e-6);
    // a river street exports only its own nodes
    let Some(Node::Chance { children, .. }) = s.game.nodes.iter().find(|n| matches!(n, Node::Chance { .. })) else { unreachable!() };
    let st = export_street(&s, children[0]).unwrap();
    let turn = export_street(&s, 0).unwrap();
    assert!(st[1] > 0.0 && turn[1] > 0.0);
    let total = s.game.nodes.iter().filter(|n| matches!(n, Node::Decision { .. })).count() as f64;
    assert!(st[1] + turn[1] < total);
}

/// The 5-card river game is unchanged by P4-1 (f32 storage only rounds): golden values from the f64 river solver.
#[test]
fn river_golden_output() {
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
    s.run(300);
    // f64 solver (before P4-1): exploitability 0.056053 % pot, EV OOP 1.853757
    assert!((s.exploitability() - 0.056053).abs() < 0.005, "{}", s.exploitability());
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
        c.raise_sizes = [vec![1.0], vec![1.0]];
        c.max_raises = raises;
        c.allin_threshold = 0.1;
        let t0 = std::time::Instant::now();
        let mut s = Solver::new(Game::new(c).unwrap());
        println!("sizes {sizes:?} raises {raises}: nodes {} hands {}/{} buffer {}M", s.game.nodes.len(), s.game.hands[0].cards.len(), s.game.hands[1].cards.len(), s.game.buffer_len as f64 / 1e6);
        for k in 0..4 {
            s.run(25);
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
    c.raise_sizes = [vec![0.6, 1.0], vec![0.6, 1.0]];
    c.max_raises = 3;
    c.allin_threshold = 0.1;
    assert_eq!(Game::new(c).err(), Some(GameError::TreeTooLarge));

    let wide = ["AA", "KK", "QQ", "JJ", "TT", "99", "88", "77", "66", "55", "AK", "AQ", "AJ", "AT", "A9", "A5", "KQ", "KJ", "KT", "K9", "QJ", "QT", "JT", "T9", "98", "87", "76", "65"];
    // 2 sizes, 1 raise, SPR 5 (the largest turn spot of the perf grid) and 3 sizes, 2 raises, SPR 5
    for (sizes, raises) in [(vec![0.33, 0.75], 1), (vec![0.33, 0.75, 1.5], 2)] {
        let mut c = cfg("Ks 8h 5d 2c", &wide, &wide, sizes);
        c.pot = 12.0;
        c.stack = 60.0;
        c.raise_sizes = [vec![1.0], vec![1.0]];
        c.max_raises = raises;
        c.allin_threshold = 0.1;
        let g = Game::new(c).unwrap();
        assert!(g.nodes.len() < MAX_NODES / 4, "{} nodes", g.nodes.len());
        let s = Solver::new(g);
        let v = export(&s);
        assert_eq!(v.capacity(), v.len(), "export allocates its exact length");
    }
}

/// Buffers are allocated lazily (QA P4-1 code review: the worker frees the old solve between create and run).
#[test]
fn solver_buffers_are_allocated_by_the_first_run() {
    let mut s = Solver::new(Game::new(cfg("Ah 8d 5c 2s Kc", &["AA", "QQ"], &["KK", "JJ"], vec![0.5])).unwrap());
    let e0 = s.exploitability(); // uniform strategies, no buffers yet
    assert!(e0.is_finite() && e0 > 0.0);
    assert_eq!(export_street(&s, 0).unwrap()[1] as usize, s.game.nodes.iter().filter(|n| matches!(n, Node::Decision { .. })).count());
    s.run(0);
    s.run(200);
    assert!(s.exploitability() < e0);
}
