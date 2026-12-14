#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"

contracts=(quorum-mock-oracle quorum-router quorum-example-consumer)
artifacts=(quorum_mock_oracle quorum_router quorum_example_consumer quorum_eval)
mode="${1:-build}"
case "$mode" in build | --verify | --verify-contracts) ;; *) echo "usage: $0 [--verify | --verify-contracts]" >&2; exit 2 ;; esac

sha() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$@"; else shasum -a 256 "$@"; fi
}

if ! stellar contract build --help >/dev/null 2>&1; then
  echo "stellar cli is required, install version 30 or newer" >&2
  exit 2
fi

for package in "${contracts[@]}"; do
  stellar contract build --package "$package" >/dev/null
done

remap="--remap-path-prefix=$root=/src --remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=/cargo"
RUSTFLAGS="$remap" cargo build --release --target wasm32-unknown-unknown --package quorum-wasm --quiet

out="$root/artifacts"
if [ "$mode" != "build" ]; then
  out="$(mktemp -d)"
fi
mkdir -p "$out"
for name in "${artifacts[@]}"; do
  case "$name" in
    quorum_eval) from="target/wasm32-unknown-unknown/release/quorum_wasm.wasm" ;;
    *) from="target/wasm32v1-none/release/$name.wasm" ;;
  esac
  cp "$from" "$out/$name.wasm"
done
(cd "$out" && sha "${artifacts[@]/%/.wasm}" > SHA256SUMS)

if [ "$mode" != "build" ]; then
  keep='.'
  if [ "$mode" = "--verify-contracts" ]; then keep='^[0-9a-f]+  quorum_(mock_oracle|router|example_consumer)\.wasm$'; fi
  if diff -u <(grep -E "$keep" "$root/artifacts/SHA256SUMS") <(grep -E "$keep" "$out/SHA256SUMS"); then
    echo "artifacts match a fresh build"
  else
    echo "artifacts differ from a fresh build, run scripts/build-artifacts.sh and commit the result" >&2
    exit 1
  fi
fi
