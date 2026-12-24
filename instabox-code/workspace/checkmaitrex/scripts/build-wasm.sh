#!/usr/bin/env bash
# Reproducible Rust/WASM build for the CheckmaîtréX chess core.
#
# Prerequisites:
#   - Rust toolchain with the wasm32-unknown-unknown target
#       rustup target add wasm32-unknown-unknown
#   - wasm-bindgen CLI with the SAME version as the crate dependency
#     (pinned: 0.2.130). Download the prebuilt CLI from
#     https://github.com/wasm-bindgen/wasm-bindgen/releases/tag/0.2.130
#     and put `wasm-bindgen` on PATH, or set WASM_BINDGEN=/path/to/it.
#
# Output: public/wasm/chess-core/ (committed; Vite copies it to dist/).
# The frontend treats a missing build as "unavailable" and falls back to
# chess.js, so this script is only needed when the Rust core changes.
set -euo pipefail

cd "$(dirname "$0")/.."

WASM_BINDGEN_BIN="${WASM_BINDGEN:-wasm-bindgen}"
if ! command -v "$WASM_BINDGEN_BIN" >/dev/null 2>&1; then
  echo "wasm-bindgen CLI not found. Set WASM_BINDGEN=/path/to/wasm-bindgen (version 0.2.130)." >&2
  exit 1
fi

cargo build --release --target wasm32-unknown-unknown \
  --manifest-path crates/chess-wasm/Cargo.toml

mkdir -p public/wasm/chess-core
"$WASM_BINDGEN_BIN" \
  --target web \
  --out-dir public/wasm/chess-core \
  --out-name chess_core \
  crates/chess-wasm/target/wasm32-unknown-unknown/release/chess_wasm.wasm

echo "WASM bindings written to public/wasm/chess-core/"
