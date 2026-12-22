# Reviewer: QA round P4-0 (postflop river solver)

Scope: `git diff origin/main...HEAD` in /home/user/wt-postflop. These issues were not raised by the earlier code-review, simplify or security passes.
Probe scripts (read-only, they use the committed wasm): `qa/scripts/p4-0-review.mjs` (sizes and timings), `qa/scripts/p4-0-allin.mjs`, `qa/scripts/p4-0-trap.mjs`.

**Checked and OK (no finding):**
- Memory views after `memory.grow`. `createRiver` creates its view after `pf_alloc`. `result()` creates its view after `pf_export`, and `pf_export_len` does not allocate. The copy is taken with `.slice()` before decoding.
- `pf_free` uses a capacity that matches `Vec::with_capacity(len.max(1))`, which gives exactly the requested capacity.
- Abort and Stop work. The worker is terminated, the old promise is ignored, and `busy` is reset correctly.
- `Result` memoisation is correct, and `setPath` is stable.
- The committed `solver.wasm` is byte-identical to a fresh build with the pinned 1.97.0 toolchain, so the CI freshness check is sound.
- The exploitability check every 25 iterations costs about one iteration, roughly 4% overhead.

---

## R-1 (major): the solver always adds an all-in bet/raise, but the UI says "only the sizes you choose" (CONFIRMED)
- **Where:** `crates/postflop/src/game.rs:212` (`.chain(std::iter::once(max_to))`). The UI text that contradicts it is at `src/components/PostflopLab.tsx:130` ("chỉ có các size cược bạn chọn"). `docs/POSTFLOP.md` does not mention it either.
- **What's wrong:** every node where a bet or raise is allowed gets an extra all-in action.
- **Reproduced** (`p4-0-allin.mjs`): pot 12, stack 18, bets = [33%], maxRaises 0. OOP's root actions are `check, bet 3.96, allin 18.00`. The default spot (OOP bets 33/75) also gets a 150%-pot jam option the user never entered.
- **Why it matters:**
  - Strategies and EVs differ materially from the tree the user asked for.
  - The tree grows by one action per node (more memory and time; see R-2).
  - It conflicts with the CLAUDE.md rule to label approximations honestly.
- **Fix:** either make all-in opt-in (a checkbox, or a config flag in `Config` / the input layout, which needs a version bump), or keep it and say so in the UI and docs ("luôn có thêm lựa chọn all-in"). Add a Rust test that pins the action list.

## R-2 (major): the UI accepts trees that use about 430 MiB of wasm memory, and that memory is kept for the life of the page (CONFIRMED)
- **Where:** the UI caps are at `PostflopLab.tsx:35` and `:88`. The budget is at `game.rs:101-103`, and the long-lived worker is at `postflopClient.ts:488`.
- **Reproduced** (`p4-0-review.mjs max`): pot 1, stack 10000, 4 bet sizes per player, 4 raise sizes, maxRaises 4 (all allowed by the form), full ranges.
  - `pf_new` succeeds with wasm memory at 171 MiB. After one iteration plus export, it reaches **427 MiB**.
  - Speed: 279 ms per iteration, so 2000 iterations take about 9 minutes, and the first progress update arrives after about 7 s.
  - `TreeTooLarge` is never reached (about 11M entries against a 16M cap).
  - The export alone is 11.15M f64 (89 MB). It is copied again by `.slice()` and by the structured clone to the main thread, so it is held three times at peak.
  - Wasm memory never shrinks, and the worker is kept after a successful solve. A tab that solves one big spot therefore holds about 430 MiB until reload. On mobile, `memory.grow` failing means a Rust OOM, which traps (see R-3).
- **Mismatch with the code comment:** the comment says "so 256 MiB", but the real peak is about 2.6x the regret+strategy buffers (nodes plus the export `out` vector plus transients).
- **Fix:**
  - Count the whole footprint in the budget, or lower `MAX_BUFFER_LEN` (for example 4M entries), so `TreeTooLarge` fires for UI-reachable extremes.
  - Have the worker post `result` with a transfer list (the strategy `ArrayBuffer`).
  - Have the client `terminate()` the worker after a solve above some size, or always (wasm recompiles fast; about 65 KB, HTTP-cached).

## R-3 (minor): a wasm trap leaves the cached engine with leaked native memory (PLAUSIBLE; the trap itself is CONFIRMED)
- **Where:** `postflopWorker.ts:503` and `:518-519`, `postflop.ts:365-368`.
- **What happens:** with `panic = "abort"`, any panic or OOM traps (`RuntimeError: unreachable`, confirmed by `p4-0-trap.mjs`). The instance stays usable, and the worker reports the error but keeps the same engine.
- **What leaks:**
  - A trap inside `pf_new` skips `pf_free(ptr)`, and also leaks the partly built `Game` or `Solver`.
  - A trap inside `pf_export` leaks the partial `v` and per-hand vectors.
  - With R-2, one OOM on mobile can leave hundreds of MiB pinned, and the next solve fails sooner.
- **Fix:** in the worker's `catch`, if `err instanceof WebAssembly.RuntimeError`, reset the engine (or `self.close()` so the client's `onerror` / crash path spawns a fresh worker). In `createRiver`, put `pf_free` in a `finally`.

## R-4 (minor): the CFR hot loop allocates several vectors per node per traversal (PLAUSIBLE, not benchmarked)
- **Where:** `solver.rs:42-43`, `69` (`children.clone()`), `74` (`current_strategy` makes a new Vec), `79`/`99` (one reach Vec per action), `84` (child values), `115`/`119`/`154` (`compat_totals` and `showdown_sums` each allocate 1 to 3 Vecs per terminal).
- **Cost:** for the default spot, about 1.8 ms per iteration in wasm against the documented about 0.5 ms natively. dlmalloc in wasm is comparatively slow.
- **Fix (when P4-1 makes trees bigger):**
  - Iterate children by index instead of cloning.
  - Keep scratch buffers per depth in `Solver` (depth is at most max_raises + 3).
  - Write terminal values into a caller-provided slice.
  - Compute `total` in `showdown_sums` from the same per-card sums.
- Add a `bench/` budget before optimising.

## R-5 (minor): "Dừng" (Stop) throws away all work, and a run that hits the iteration cap is not flagged (CONFIRMED by reading the code)
- **Where:** `PostflopLab.tsx:109`, `:115`, `:153`, `:186`.
- **Stop:** the abort terminates the worker, so a 5-minute solve that is nearly converged gives nothing.
- **Iteration cap:** when 2000 iterations end above the 0.1% target, the summary looks the same as a converged result.
- **Fix:**
  - Add a time budget in the request: `onProgress` returns `false` once a deadline passes, and the partial result is returned. Expose it as "Dừng và xem kết quả".
  - Show a warning when `exploitability > target`.

## R-6 (minor): `encodeInput` does not check range length (CONFIRMED by reading the code)
- **Where:** `postflop.ts:272-275`.
- **What happens:** a `ranges[p]` shorter than 1326 is silently zero-padded. A longer `ranges[0]` overwrites the start of the IP block, and a longer `ranges[1]` throws a raw `RangeError`.
- **Fix:** throw a clear error when the length is not `NUM_COMBOS`. The UI always passes 1326, but this is the public wrapper API used by tests and future callers.
