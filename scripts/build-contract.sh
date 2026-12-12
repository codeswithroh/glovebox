#!/usr/bin/env bash
# Reproducible build of the Glovebox contract.
# Same toolchain (rust-toolchain.toml) + same Cargo.lock + paths remapped => same wasm bytes on any machine.
set -euo pipefail
cd "$(dirname "$0")/../contracts/glovebox"
SYSROOT="$(rustc --print sysroot)"
export CARGO_TARGET_DIR="$PWD/target"
export SOURCE_DATE_EPOCH=0
export RUSTFLAGS="--remap-path-prefix=$PWD=/glovebox --remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=/cargo --remap-path-prefix=$SYSROOT=/rust"
cargo build --locked --release --target wasm32-wasip2
OUT=target/wasm32-wasip2/release/glovebox.wasm
cp "$OUT" ../../packages/mcp/glovebox.wasm
cp "$OUT" ../../apps/web/public/glovebox.wasm
if command -v sha256sum >/dev/null; then sha256sum "$OUT"; else shasum -a 256 "$OUT"; fi
