//! GTO Trainer postflop solver (prototype): heads-up turn + river CFR, exported to WebAssembly with a
//! plain C ABI (no wasm-bindgen) so the build needs only `rustc` and the wasm32 target.
//!
//! JS protocol (see `src/lib/postflop/postflop.ts`):
//! 1. `pf_alloc(n)` -> ptr to room for n f64 (8-byte aligned); write the input (`encode_input`
//!    layout below); `pf_new(ptr, n)` -> handle (0 on error: `pf_last_error()` then gives the
//!    `GameError` code); `pf_free(ptr, n)`.
//! 2. `pf_run(handle, iterations)`, `pf_exploitability(handle)` as often as wanted; `pf_buffer_len(handle)`: the
//!    tree's strategy entries (solve time grows with it).
//! 3. `pf_export(handle)` -> ptr to an f64 buffer of `pf_export_len(handle)` values (valid until
//!    the next call on this handle): the tree without strategies. `pf_export_street(handle, root)`:
//!    the average strategies of one street (same validity). `pf_destroy(handle)`.
//!
//! Input layout (f64): [version = 3, pot, stack, allin_threshold, max_raises, add_allin (0/1),
//!   n_board (4 or 5), board cards..., then per player (OOP, IP): n_bets, bet sizes..., n_raises,
//!   raise sizes..., then 1326 OOP weights, 1326 IP weights].
//! Export layout (f64): [version = 3, iterations, exploitability %, ev OOP, ev IP, n_nodes,
//!   n_hands OOP, n_hands IP], per player its hands as (card1, card2, weight, ev, equity),
//!   then per node: [type (0 decision, 1 fold, 2 showdown, 3 chance), player or folder (-1 otherwise),
//!   x OOP, x IP, n_children, per child (action kind, to, child) for a decision node or
//!   (river card, child, 0) for a chance node].
//! Street layout (f64): [version = 3, n_decisions, per decision node reachable from `root` without
//!   crossing a chance node: (node id, n_values, average strategy [action][hand])].

pub mod eval;
pub mod game;
pub mod solver;

use game::{Config, Game, GameError, Node, NUM_COMBOS};
use solver::Solver;
use std::sync::atomic::{AtomicU32, Ordering};

pub const FORMAT_VERSION: f64 = 3.0;

/// Decodes the input buffer; value rules (board, sizes, limits) are `Config::validate`'s job.
pub fn parse_input(v: &[f64]) -> Result<Config, GameError> {
    let mut i = 0usize;
    let mut next = || -> Result<f64, GameError> {
        let x = *v.get(i).ok_or(GameError::Input)?;
        i += 1;
        Ok(x)
    };
    if next()? != FORMAT_VERSION {
        return Err(GameError::Input);
    }
    let pot = next()?;
    let stack = next()?;
    let allin_threshold = next()?;
    let max_raises = next()?;
    let add_allin = match next()? {
        0.0 => false,
        1.0 => true,
        _ => return Err(GameError::Input),
    };
    let n_board = count(next()?)?;
    if n_board > 5 {
        return Err(GameError::Board);
    }
    let mut board = Vec::with_capacity(n_board);
    for _ in 0..n_board {
        board.push(count(next()?)?.min(255) as u8);
    }
    let sizes = |next: &mut dyn FnMut() -> Result<f64, GameError>| -> Result<Vec<f64>, GameError> {
        let n = count(next()?)?;
        if n > 8 {
            return Err(GameError::Settings);
        }
        (0..n).map(|_| next()).collect()
    };
    let b0 = sizes(&mut next)?;
    let r0 = sizes(&mut next)?;
    let b1 = sizes(&mut next)?;
    let r1 = sizes(&mut next)?;
    let range = |next: &mut dyn FnMut() -> Result<f64, GameError>| (0..NUM_COMBOS).map(|_| next()).collect::<Result<Vec<f64>, _>>();
    let w0 = range(&mut next)?;
    let w1 = range(&mut next)?;
    Ok(Config {
        pot,
        stack,
        board,
        bet_sizes: [b0, b1],
        raise_sizes: [r0, r1],
        allin_threshold,
        max_raises: count(max_raises)?.min(u32::MAX as usize) as u32,
        add_allin,
        ranges: [w0, w1],
    })
}

/// A non-negative integer field of the input.
fn count(x: f64) -> Result<usize, GameError> {
    if x >= 0.0 && x.fract() == 0.0 && x < 1e9 {
        Ok(x as usize)
    } else {
        Err(GameError::Input)
    }
}

pub fn encode_input(cfg: &Config) -> Vec<f64> {
    let mut v = vec![FORMAT_VERSION, cfg.pot, cfg.stack, cfg.allin_threshold, cfg.max_raises as f64, cfg.add_allin as u8 as f64, cfg.board.len() as f64];
    v.extend(cfg.board.iter().map(|&c| c as f64));
    for p in 0..2 {
        v.push(cfg.bet_sizes[p].len() as f64);
        v.extend(&cfg.bet_sizes[p]);
        v.push(cfg.raise_sizes[p].len() as f64);
        v.extend(&cfg.raise_sizes[p]);
    }
    v.extend(&cfg.ranges[0]);
    v.extend(&cfg.ranges[1]);
    v
}

pub fn export(s: &Solver) -> Vec<f64> {
    let g = &s.game;
    // exact length, so a large tree is not copied by Vec doubling (QA P4-1 R-2)
    let edges: usize = g
        .nodes
        .iter()
        .map(|n| match n {
            Node::Decision { children, .. } | Node::Chance { children, .. } => children.len(),
            _ => 0,
        })
        .sum();
    let mut v = Vec::with_capacity(8 + 5 * (g.hands[0].cards.len() + g.hands[1].cards.len()) + 5 * g.nodes.len() + 3 * edges);
    // one average-strategy walk per player gives both the per-hand and the root EVs
    let per_hand = [s.hand_ev_equity(0), s.hand_ev_equity(1)];
    v.extend([
        FORMAT_VERSION,
        s.iterations as f64,
        s.exploitability(),
        per_hand[0].2,
        per_hand[1].2,
        g.nodes.len() as f64,
        g.hands[0].cards.len() as f64,
        g.hands[1].cards.len() as f64,
    ]);
    for (p, (ev, eq, _)) in per_hand.iter().enumerate() {
        for h in 0..g.hands[p].cards.len() {
            let (a, b) = g.hands[p].cards[h];
            v.extend([a as f64, b as f64, g.hands[p].weight[h], ev[h], eq[h]]);
        }
    }
    for n in &g.nodes {
        match n {
            Node::Decision { player, x, actions, children, .. } => {
                v.extend([0.0, *player as f64, x[0], x[1], actions.len() as f64]);
                for (a, c) in actions.iter().zip(children) {
                    v.extend([a.kind as u8 as f64, a.to, *c as f64]);
                }
            }
            Node::Fold { folder, x } => v.extend([1.0, *folder as f64, x[0], x[1], 0.0]),
            Node::Showdown { x, .. } => v.extend([2.0, -1.0, x[0], x[1], 0.0]),
            Node::Chance { x, cards, children } => {
                v.extend([3.0, -1.0, x[0], x[1], cards.len() as f64]);
                for (c, ch) in cards.iter().zip(children) {
                    v.extend([*c as f64, *ch as f64, 0.0]);
                }
            }
        }
    }
    v
}

/// Average strategies of the decision nodes reachable from `root` without crossing a chance node (one street), or
/// None when `root` is not a node.
pub fn export_street(s: &Solver, root: usize) -> Option<Vec<f64>> {
    let g = &s.game;
    g.nodes.get(root)?;
    let mut v = vec![FORMAT_VERSION, 0.0];
    let mut stack = vec![root];
    while let Some(id) = stack.pop() {
        if let Node::Decision { children, .. } = &g.nodes[id] {
            let strat = s.average_strategy(id);
            v.extend([id as f64, strat.len() as f64]);
            v.extend(strat);
            v[1] += 1.0;
            stack.extend(children);
        }
    }
    Some(v)
}

pub struct Handle {
    solver: Solver,
    out: Vec<f64>,
}

#[no_mangle]
pub extern "C" fn pf_alloc(len: usize) -> *mut f64 {
    let mut b = Vec::<f64>::with_capacity(len.max(1));
    let p = b.as_mut_ptr();
    std::mem::forget(b);
    p
}

/// # Safety
/// `ptr` must come from `pf_alloc(len)` with the same `len`, and be freed once.
#[no_mangle]
pub unsafe extern "C" fn pf_free(ptr: *mut f64, len: usize) {
    drop(Vec::from_raw_parts(ptr, 0, len.max(1)));
}

/// # Safety
/// `ptr` must point to `len` initialised, 8-byte aligned f64 values.
#[no_mangle]
pub unsafe extern "C" fn pf_new(ptr: *const f64, len: usize) -> *mut Handle {
    let input = std::slice::from_raw_parts(ptr, len);
    let (handle, err) = match parse_input(input).and_then(Game::new) {
        Ok(game) => (Box::into_raw(Box::new(Handle { solver: Solver::new(game), out: Vec::new() })), 0),
        Err(e) => (std::ptr::null_mut(), e as u32),
    };
    LAST_ERROR.store(err, Ordering::Relaxed);
    handle
}

static LAST_ERROR: AtomicU32 = AtomicU32::new(0);

/// Why the last `pf_new` failed: 0 = it did not, else a `GameError` code.
#[no_mangle]
pub extern "C" fn pf_last_error() -> u32 {
    LAST_ERROR.load(Ordering::Relaxed)
}

/// # Safety
/// `h` must be a live handle from `pf_new`; it is invalid afterwards.
#[no_mangle]
pub unsafe extern "C" fn pf_destroy(h: *mut Handle) {
    if !h.is_null() {
        drop(Box::from_raw(h));
    }
}

/// # Safety
/// `h` must be a live handle from `pf_new`.
#[no_mangle]
pub unsafe extern "C" fn pf_run(h: *mut Handle, iterations: u32) {
    (*h).solver.run(iterations);
}

/// Size of the solve's regret / strategy buffers (entries): solving time grows with it, so the page can warn before a
/// long solve (QA P4-1 perf F-2).
///
/// # Safety
/// `h` must be a live handle from `pf_new`.
#[no_mangle]
pub unsafe extern "C" fn pf_buffer_len(h: *mut Handle) -> usize {
    (*h).solver.game.buffer_len
}

/// # Safety
/// `h` must be a live handle from `pf_new`.
#[no_mangle]
pub unsafe extern "C" fn pf_exploitability(h: *mut Handle) -> f64 {
    (*h).solver.exploitability()
}

/// # Safety
/// `h` must be a live handle from `pf_new`.
#[no_mangle]
pub unsafe extern "C" fn pf_export(h: *mut Handle) -> *const f64 {
    let h = &mut *h;
    h.out = export(&h.solver);
    h.out.as_ptr()
}

/// Strategies of one street (`export_street`); an empty buffer (length 0) when `root` is out of range.
///
/// # Safety
/// `h` must be a live handle from `pf_new`.
#[no_mangle]
pub unsafe extern "C" fn pf_export_street(h: *mut Handle, root: u32) -> *const f64 {
    let h = &mut *h;
    h.out = export_street(&h.solver, root as usize).unwrap_or_default();
    h.out.as_ptr()
}

/// # Safety
/// `h` must be a live handle from `pf_new`, after `pf_export` or `pf_export_street`.
#[no_mangle]
pub unsafe extern "C" fn pf_export_len(h: *mut Handle) -> usize {
    (*h).out.len()
}

/// 7-card evaluator, exposed for parity tests against `src/lib/evaluator.ts`.
#[no_mangle]
pub extern "C" fn pf_eval7(c0: u32, c1: u32, c2: u32, c3: u32, c4: u32, c5: u32, c6: u32) -> u32 {
    let cards = [c0, c1, c2, c3, c4, c5, c6].map(|c| (c & 63) as u8);
    if cards.iter().any(|&c| c >= 52) {
        return 0;
    }
    eval::evaluate(&cards)
}

#[cfg(test)]
mod tests;
