//! GTO Trainer postflop solver (prototype): heads-up river CFR, exported to WebAssembly with a
//! plain C ABI (no wasm-bindgen) so the build needs only `rustc` and the wasm32 target.
//!
//! JS protocol (see `src/lib/postflop/postflop.ts`):
//! 1. `pf_alloc(n)` -> ptr to room for n f64 (8-byte aligned); write the input (`encode_input`
//!    layout below); `pf_new(ptr, n)` -> handle (0 on error: `pf_last_error()` is then 1 for an
//!    invalid input, 2 for a tree over `MAX_BUFFER_LEN`); `pf_free(ptr, n)`.
//! 2. `pf_run(handle, iterations)`, `pf_exploitability(handle)` as often as wanted.
//! 3. `pf_export(handle)` -> ptr to an f64 buffer of `pf_export_len(handle)` values (valid until
//!    the next call on this handle); `pf_destroy(handle)`.
//!
//! Input layout (f64): [version = 1, pot, stack, allin_threshold, max_raises, board x5,
//!   then per player (OOP, IP): n_bets, bet sizes..., n_raises, raise sizes...,
//!   then 1326 OOP weights, 1326 IP weights].
//! Export layout (f64): [version = 1, iterations, exploitability %, ev OOP, ev IP, n_nodes,
//!   n_hands OOP, n_hands IP], per player its hands as (card1, card2, weight, ev, equity),
//!   then per node: [type (0 decision, 1 fold, 2 showdown), player or folder (-1 showdown), x OOP,
//!   x IP, n_actions, per action (kind, to, child)], and for a decision node its average
//!   strategy [action][hand].

pub mod eval;
pub mod game;
pub mod solver;

use game::{Config, Game, Node, ERR_TREE_TOO_LARGE, NUM_COMBOS};
use solver::Solver;
use std::sync::atomic::{AtomicU32, Ordering};

pub const FORMAT_VERSION: f64 = 1.0;

pub fn parse_input(v: &[f64]) -> Result<Config, &'static str> {
    let mut i = 0usize;
    let mut next = || -> Result<f64, &'static str> {
        let x = *v.get(i).ok_or("input too short")?;
        i += 1;
        Ok(x)
    };
    if next()? != FORMAT_VERSION {
        return Err("unsupported input version");
    }
    let pot = next()?;
    let stack = next()?;
    let allin_threshold = next()?;
    let max_raises = next()?;
    let mut board = Vec::with_capacity(5);
    for _ in 0..5 {
        let c = next()?;
        if !(c >= 0.0 && c < 52.0 && c.fract() == 0.0) {
            return Err("invalid board card");
        }
        board.push(c as u8);
    }
    let sizes = |next: &mut dyn FnMut() -> Result<f64, &'static str>| -> Result<Vec<f64>, &'static str> {
        let n = next()?;
        if !(n >= 0.0 && n <= 8.0 && n.fract() == 0.0) {
            return Err("at most 8 sizes per list");
        }
        (0..n as usize).map(|_| next()).collect()
    };
    let b0 = sizes(&mut next)?;
    let r0 = sizes(&mut next)?;
    let b1 = sizes(&mut next)?;
    let r1 = sizes(&mut next)?;
    let range = |next: &mut dyn FnMut() -> Result<f64, &'static str>| (0..NUM_COMBOS).map(|_| next()).collect::<Result<Vec<f64>, _>>();
    let w0 = range(&mut next)?;
    let w1 = range(&mut next)?;
    if !(max_raises >= 0.0 && max_raises.fract() == 0.0 && max_raises <= 8.0) {
        return Err("max raises must be an integer in 0..8");
    }
    Ok(Config {
        pot,
        stack,
        board,
        bet_sizes: [b0, b1],
        raise_sizes: [r0, r1],
        allin_threshold,
        max_raises: max_raises as u32,
        ranges: [w0, w1],
    })
}

pub fn encode_input(cfg: &Config) -> Vec<f64> {
    let mut v = vec![FORMAT_VERSION, cfg.pot, cfg.stack, cfg.allin_threshold, cfg.max_raises as f64];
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
    let mut v = vec![
        FORMAT_VERSION,
        s.iterations as f64,
        s.exploitability(),
        s.root_ev(0),
        s.root_ev(1),
        g.nodes.len() as f64,
        g.hands[0].cards.len() as f64,
        g.hands[1].cards.len() as f64,
    ];
    for p in 0..2 {
        let (ev, eq) = s.hand_ev_equity(p);
        for h in 0..g.hands[p].cards.len() {
            let (a, b) = g.hands[p].cards[h];
            v.extend([a as f64, b as f64, g.hands[p].weight[h], ev[h], eq[h]]);
        }
    }
    for (id, n) in g.nodes.iter().enumerate() {
        match n {
            Node::Decision { player, x, actions, children, .. } => {
                v.extend([0.0, *player as f64, x[0], x[1], actions.len() as f64]);
                for (a, c) in actions.iter().zip(children) {
                    v.extend([a.kind as u8 as f64, a.to, *c as f64]);
                }
                v.extend(s.average_strategy(id));
            }
            Node::Fold { folder, x } => v.extend([1.0, *folder as f64, x[0], x[1], 0.0]),
            Node::Showdown { x } => v.extend([2.0, -1.0, x[0], x[1], 0.0]),
        }
    }
    v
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
        Err(e) if e == ERR_TREE_TOO_LARGE => (std::ptr::null_mut(), 2),
        Err(_) => (std::ptr::null_mut(), 1),
    };
    LAST_ERROR.store(err, Ordering::Relaxed);
    handle
}

static LAST_ERROR: AtomicU32 = AtomicU32::new(0);

/// Why the last `pf_new` failed: 0 = it did not, 1 = invalid input, 2 = betting tree too large.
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

/// # Safety
/// `h` must be a live handle from `pf_new`.
#[no_mangle]
pub unsafe extern "C" fn pf_exploitability(h: *mut Handle) -> f64 {
    (*h).solver.exploitability()
}

/// Size of the decision-node buffers (actions x hands summed over nodes): a memory estimate.
/// # Safety
/// `h` must be a live handle from `pf_new`.
#[no_mangle]
pub unsafe extern "C" fn pf_buffer_len(h: *mut Handle) -> usize {
    (*h).solver.game.buffer_len
}

/// # Safety
/// `h` must be a live handle from `pf_new`.
#[no_mangle]
pub unsafe extern "C" fn pf_export(h: *mut Handle) -> *const f64 {
    let h = &mut *h;
    h.out = export(&h.solver);
    h.out.as_ptr()
}

/// # Safety
/// `h` must be a live handle from `pf_new`, after `pf_export`.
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
