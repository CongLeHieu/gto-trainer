//! GTO Trainer postflop solver (prototype): heads-up flop + turn + river CFR, exported to WebAssembly with a
//! plain C ABI (no wasm-bindgen) so the build needs only `rustc` and the wasm32 target.
//!
//! JS protocol (see `src/lib/postflop/postflop.ts`):
//! 1. `pf_alloc(n)` -> ptr to room for n f64 (8-byte aligned); write the input (`encode_input`
//!    layout below); `pf_new(ptr, n)` -> handle (0 on error: `pf_last_error()` then gives the
//!    `GameError` code); `pf_free(ptr, n)`.
//! 2. `pf_run(handle, iterations)` (0, or a `GameError` code), `pf_exploitability(handle)` as often as wanted; `pf_buffer_len(handle)`: the
//!    tree's strategy entries (solve time grows with it).
//! 3. `pf_export(handle)` -> ptr to an f64 buffer of `pf_export_len(handle)` values (valid until
//!    the next call on this handle): the summary and the hands. `pf_export_street(handle, root)`: the
//!    nodes and average strategies of one street (same validity). `pf_action_ev(handle, node, reach, n)`: the EV of every
//!    action at a node, [action][hand] (`Solver::action_ev`; same validity). `pf_destroy(handle)`.
//!
//! `pf_set_skew(handle, player, ptr, n)`: `pf_action_ev` then answers for an opponent that deviates from its strategy
//! (`skew.rs`; n = 0: as solved again).
//!
//! Input layout (f64): [version = 6, pot, stack, allin_threshold, add_allin (0/1), donk (0/1), oop_raised (0/1), n_board
//!   (3 to 5), board cards..., then per street (flop, turn, river): max_raises, last_allin (0/1), per player (OOP, IP): n_bets, bet sizes..., n_raises,
//!   raise sizes..., then 1326 OOP weights, 1326 IP weights].
//! Export layout (f64): [version = 6, iterations, exploitability %, ev OOP, ev IP, n_nodes (of the whole tree),
//!   n_hands OOP, n_hands IP], per player its hands as (card1, card2, weight, ev, equity).
//! Street layout (f64): [version = 6, n, per node reachable from `root` without going below a chance node: id, type
//!   (0 decision, 1 fold, 2 showdown, 3 chance, 4 runout), player or folder (-1 otherwise), x OOP, x IP, n_children,
//!   per child (action kind, to, child) for a decision node or (card, child, suits) for a chance node, and for a decision
//!   node its average strategy [action][hand]]. `suits`: the suit permutation from the cards the child was solved for to
//!   this card's, as base-4 digits (digit s, lowest first = the new suit of s; 228 = no change).

pub mod eval;
pub mod game;
pub mod skew;
pub mod solver;

use game::{Config, Game, GameError, Node, StreetSizes, Utility, NUM_COMBOS};
use solver::Solver;
use std::sync::atomic::{AtomicU32, Ordering};

pub const FORMAT_VERSION: f64 = 7.0;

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
    let flag = |x: f64| match x {
        0.0 => Ok(false),
        1.0 => Ok(true),
        _ => Err(GameError::Input),
    };
    let add_allin = flag(next()?)?;
    let donk = flag(next()?)?;
    let oop_raised = flag(next()?)?;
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
    let mut streets: [StreetSizes; 3] = Default::default();
    for s in &mut streets {
        s.max_raises = count(next()?)? as u32;
        s.last_allin = flag(next()?)?;
        for p in 0..2 {
            s.bets[p] = sizes(&mut next)?;
            s.raises[p] = sizes(&mut next)?;
        }
    }
    let range = |next: &mut dyn FnMut() -> Result<f64, GameError>| (0..NUM_COMBOS).map(|_| next()).collect::<Result<Vec<f64>, _>>();
    let w0 = range(&mut next)?;
    let w1 = range(&mut next)?;
    // 0: chips; else the length of both players' tables, then [worth of busting, of busting the opponent, table] of each
    let n = count(next()?)?;
    let utility = if n == 0 {
        None
    } else if n > 1025 {
        return Err(GameError::Settings);
    } else {
        let mut one = || -> Result<Utility, GameError> {
            Ok(Utility { ends: [next()?, next()?], table: (0..n).map(|_| next()).collect::<Result<_, _>>()? })
        };
        Some([one()?, one()?])
    };
    Ok(Config {
        pot,
        stack,
        board,
        streets,
        allin_threshold,
        add_allin,
        donk,
        oop_raised,
        ranges: [w0, w1],
        utility,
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
    let mut v = vec![FORMAT_VERSION, cfg.pot, cfg.stack, cfg.allin_threshold, cfg.add_allin as u8 as f64, cfg.donk as u8 as f64, cfg.oop_raised as u8 as f64, cfg.board.len() as f64];
    v.extend(cfg.board.iter().map(|&c| c as f64));
    for s in &cfg.streets {
        v.push(s.max_raises as f64);
        v.push(s.last_allin as u8 as f64);
        for p in 0..2 {
            v.push(s.bets[p].len() as f64);
            v.extend(&s.bets[p]);
            v.push(s.raises[p].len() as f64);
            v.extend(&s.raises[p]);
        }
    }
    v.extend(&cfg.ranges[0]);
    v.extend(&cfg.ranges[1]);
    v.push(cfg.utility.as_ref().map_or(0, |u| u[0].table.len()) as f64);
    for u in cfg.utility.iter().flatten() {
        v.extend(u.ends);
        v.extend(&u.table);
    }
    v
}

/// Summary, root EVs and hands; the nodes come street by street from `export_street`.
pub fn export(s: &Solver) -> Vec<f64> {
    let g = &s.game;
    // one average-strategy walk per player gives both the per-hand and the root EVs
    let per_hand = [s.hand_ev_equity(0), s.hand_ev_equity(1)];
    let mut v = vec![
        FORMAT_VERSION,
        s.iterations as f64,
        s.exploitability(),
        per_hand[0].2,
        per_hand[1].2,
        g.nodes.len() as f64,
        g.hands[0].cards.len() as f64,
        g.hands[1].cards.len() as f64,
    ];
    for (hands, (ev, eq, _)) in g.hands.iter().zip(&per_hand) {
        for (h, &(a, b)) in hands.cards.iter().enumerate() {
            v.extend([a as f64, b as f64, hands.weight[h], ev[h], eq[h]]);
        }
    }
    v
}

/// The nodes reachable from `root` without going below a chance node (one street), with their average strategies, or
/// None when `root` is not a node.
pub fn export_street(s: &Solver, root: usize) -> Option<Vec<f64>> {
    let g = &s.game;
    g.nodes.get(root)?;
    let mut v = vec![FORMAT_VERSION, 0.0];
    let mut stack = vec![root];
    while let Some(id) = stack.pop() {
        v[1] += 1.0;
        v.push(id as f64);
        match g.nodes[id] {
            Node::Decision { player, x, edges, .. } => {
                let edges = g.actions(edges);
                v.extend([0.0, player as f64, x[0], x[1], edges.len() as f64]);
                for e in edges {
                    v.extend([e.action.kind as u8 as f64, e.action.to, e.child as f64]);
                    stack.push(e.child as usize);
                }
                v.extend(s.average_strategy(id));
            }
            Node::Fold { folder, x } => v.extend([1.0, folder as f64, x[0], x[1], 0.0]),
            Node::Showdown { x, .. } => v.extend([2.0, -1.0, x, x, 0.0]),
            Node::Runout { x, .. } => v.extend([4.0, -1.0, x, x, 0.0]),
            Node::Chance { x, deals } => {
                let deals = g.deals(deals);
                v.extend([3.0, -1.0, x, x, deals.len() as f64]);
                for d in deals {
                    let suits = game::suit_map(d.perm as usize).iter().rev().fold(0, |n, &s| n * 4 + s as u32);
                    v.extend([d.card as f64, d.child as f64, suits as f64]);
                }
            }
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

/// Lets this instance build flop trees up to MAX_BUILD_BUFFER_LEN (the flop builder; too much memory for a browser).
#[no_mangle]
pub extern "C" fn pf_allow_large() {
    game::ALLOW_LARGE.store(true, Ordering::Relaxed);
}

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

/// Runs more iterations; 0, or the `GameError` code when the solver's buffers do not fit in memory.
///
/// # Safety
/// `h` must be a live handle from `pf_new`.
#[no_mangle]
pub unsafe extern "C" fn pf_run(h: *mut Handle, iterations: u32) -> u32 {
    (*h).solver.run(iterations).err().map_or(0, |e| e as u32)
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

/// One street (`export_street`); an empty buffer (length 0) when `root` is out of range.
///
/// # Safety
/// `h` must be a live handle from `pf_new`.
#[no_mangle]
pub unsafe extern "C" fn pf_export_street(h: *mut Handle, root: u32) -> *const f64 {
    let h = &mut *h;
    h.out = export_street(&h.solver, root as usize).unwrap_or_default();
    h.out.as_ptr()
}

/// `Solver::action_ev`; an empty buffer (length 0) when it gives None.
///
/// # Safety
/// `h` must be a live handle from `pf_new`, `reach` must point to `len` initialised, 8-byte aligned f64 values.
#[no_mangle]
pub unsafe extern "C" fn pf_action_ev(h: *mut Handle, node: u32, reach: *const f64, len: usize) -> *const f64 {
    let h = &mut *h;
    h.out = h.solver.action_ev(node as usize, std::slice::from_raw_parts(reach, len)).unwrap_or_default();
    h.out.as_ptr()
}

/// Skews `player`'s strategy for the next `pf_action_ev` calls (`Skew::parse` layout; `len` 0: as solved). 1 on success.
///
/// # Safety
/// `h` must be a live handle from `pf_new`, `ptr` must point to `len` initialised, 8-byte aligned f64 values.
#[no_mangle]
pub unsafe extern "C" fn pf_set_skew(h: *mut Handle, player: u32, ptr: *const f64, len: usize) -> u32 {
    let skew = if len == 0 { None } else {
        match skew::Skew::parse(player as usize, std::slice::from_raw_parts(ptr, len)) {
            None => return 0,
            s => s,
        }
    };
    (*h).solver.set_skew(skew);
    1
}

/// # Safety
/// `h` must be a live handle from `pf_new`, after `pf_export`, `pf_export_street` or `pf_action_ev`.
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
