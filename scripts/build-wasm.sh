#!/bin/sh
# Builds the postflop solver (crates/postflop) to WebAssembly and copies it next to its TS wrapper.
# Needs rustc + the wasm32 target (`rustup target add wasm32-unknown-unknown`). The .wasm is committed, so the Vercel
# build and `npm test` need no Rust toolchain; CI runs `cargo test` on the crate and checks the committed file is fresh.
set -e
cd "$(dirname "$0")/../crates/postflop"
cargo build --release --target wasm32-unknown-unknown --locked
cp target/wasm32-unknown-unknown/release/postflop.wasm ../../src/lib/postflop/solver.wasm
