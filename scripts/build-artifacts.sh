#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"

contracts=(quorum_mock_oracle quorum_router quorum_example_consumer)
mode="${1:-build}"
case "$mode" in build | --verify) ;; *) echo "usage: $0 [--verify]" >&2; exit 2 ;; esac

sha() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$@"; else shasum -a 256 "$@"; fi
}

if ! stellar contract build --help >/dev/null 2>&1; then
  echo "stellar cli is required, install version 30 or newer" >&2
  exit 2
fi

stellar contract build >/dev/null

out="$root/artifacts"
if [ "$mode" = "--verify" ]; then
  out="$(mktemp -d)"
fi
mkdir -p "$out"
for name in "${contracts[@]}"; do
  cp "target/wasm32v1-none/release/$name.wasm" "$out/$name.wasm"
done
(cd "$out" && sha "${contracts[@]/%/.wasm}" > SHA256SUMS)

if [ "$mode" = "--verify" ]; then
  if diff -u "$root/artifacts/SHA256SUMS" "$out/SHA256SUMS"; then
    echo "artifacts match a fresh build"
  else
    echo "artifacts differ from a fresh build, run scripts/build-artifacts.sh and commit the result" >&2
    exit 1
  fi
fi
