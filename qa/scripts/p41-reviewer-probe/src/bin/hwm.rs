// Peak memory of build + 1 iteration + pf_export for a tiny-range, UI-reachable turn config (AA vs QQ, 4 bets, raises 60/100, cap 3, stack 1000).
use postflop::game::*;
use postflop::solver::Solver;
fn hwm() -> String { std::fs::read_to_string("/proc/self/status").unwrap().lines().filter(|l| l.starts_with("VmHWM") || l.starts_with("VmRSS")).collect::<Vec<_>>().join(" ") }
fn card(s: &str) -> u8 { let r = "23456789TJQKA".find(&s[0..1]).unwrap() as u8; let su = "cdhs".find(&s[1..2]).unwrap() as u8; (r << 2) | su }
fn range(cls: &str) -> Vec<f64> { let r = "23456789TJQKA".find(&cls[0..1]).unwrap() as u8; let mut w = vec![0.0; NUM_COMBOS];
  for s1 in 0..4u8 { for s2 in s1+1..4u8 { w[combo_index((r<<2)|s1, (r<<2)|s2)] = 1.0; } } w }
fn main() {
    println!("start {}", hwm());
    let board: Vec<u8> = "Ks 8h 5d 2c".split(' ').map(card).collect();
    let b = vec![0.25,0.5,0.75,1.0]; let r = vec![0.6,1.0];
    let c = Config { pot: 10.0, stack: 1000.0, board, bet_sizes: [b.clone(), b], raise_sizes: [r.clone(), r], allin_threshold: 0.1, max_raises: 3, add_allin: true, ranges: [range("AA"), range("QQ")] };
    let g = Game::new(c).unwrap();
    println!("built nodes {} buffer {}: {}", g.nodes.len(), g.buffer_len, hwm());
    let mut s = Solver::new(g);
    s.run(1);
    println!("after 1 iter: {}", hwm());
    let v = postflop::export(&s);
    if let Some(path) = std::env::args().nth(1) { let bytes: Vec<u8> = v.iter().flat_map(|x| x.to_le_bytes()).collect(); std::fs::write(path, bytes).unwrap(); }
    println!("export {} f64 ({} MiB): {}", v.len(), v.len()*8/1048576, hwm());
}
