#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
oreslang_bin="${ORESLANG_BIN:-$root/.work/ores}"
cd "$root"

shopt -s nullglob
sources=("$root"/examples/*.{atto,ores} "$root"/tests/*.{atto,ores})
(( ${#sources[@]} )) || { echo "No SSR sources found" >&2; exit 1; }
for source in "${sources[@]}"; do
  echo "==> check ${source#$root/}"
  "$oreslang_bin" --check "$source"
done
