// usage: prof <input.bin> <iterations> [expl_every]
use postflop::{game::Game, parse_input, solver::Solver};
use std::time::Instant;
fn main() {
    let a: Vec<String> = std::env::args().collect();
    let bytes = std::fs::read(&a[1]).unwrap();
    let v: Vec<f64> = bytes.chunks(8).map(|c| f64::from_le_bytes(c.try_into().unwrap())).collect();
    let iters: u32 = a[2].parse().unwrap();
    let cfg = parse_input(&v).unwrap();
    let t = Instant::now();
    let g = Game::new(cfg).unwrap();
    let build = t.elapsed().as_secs_f64() * 1e3;
    let (nodes, buf) = (g.nodes.len(), g.buffer_len);
    let mut s = Solver::new(g);
    let t = Instant::now();
    s.run(iters);
    let cfr = t.elapsed().as_secs_f64() * 1e3 / iters as f64;
    let t = Instant::now();
    let e = s.exploitability();
    let br = t.elapsed().as_secs_f64() * 1e3;
    println!("nodes {nodes} entries {buf} build {build:.1} ms | cfr {cfr:.2} ms/it | expl {e:.6}% ({br:.1} ms) | ev0 {:.9}", s.root_ev(0));
}
