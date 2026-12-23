use postflop::{game::{Game, Node}, parse_input};
fn main() {
    let a: Vec<String> = std::env::args().collect();
    let bytes = std::fs::read(&a[1]).unwrap();
    let v: Vec<f64> = bytes.chunks(8).map(|c| f64::from_le_bytes(c.try_into().unwrap())).collect();
    let g = Game::new(parse_input(&v).unwrap()).unwrap();
    let (mut dec, mut fold, mut sd, mut sd_allin, mut ch, mut ch_allin, mut dec_turn) = (0, 0, 0, 0, 0, 0, 0);
    let mut under_chance = vec![false; g.nodes.len()];
    for (i, n) in g.nodes.iter().enumerate() {
        match n {
            Node::Decision { children, .. } => { dec += 1; if !under_chance[i] { dec_turn += 1; } for &c in children { under_chance[c] = under_chance[i]; } }
            Node::Fold { .. } => fold += 1,
            Node::Showdown { .. } => sd += 1,
            Node::Chance { children, .. } => { ch += 1; let ai = matches!(g.nodes[children[0]], Node::Showdown { .. }); if ai { ch_allin += 1; sd_allin += children.len(); } for &c in children { under_chance[c] = true; } }
        }
    }
    println!("hands {}/{} dec {dec} (turn {dec_turn}) fold {fold} showdown {sd} (all-in runouts {sd_allin}) chance {ch} (all-in {ch_allin})", g.hands[0].cards.len(), g.hands[1].cards.len());
}
