#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
oreslang_bin="${ORESLANG_BIN:-$root/.work/ores}"

bash "$root/scripts/audit.sh"
bash "$root/scripts/check.sh"

cd "$root"
tmp="$(mktemp -d "${TMPDIR:-/tmp}/ores-ssr.XXXXXX")"
trap 'rm -rf "$tmp"' EXIT

for expected in "$root"/tests/*.expected; do
  sources=()
  for candidate in "${expected%.expected}".{atto,ores}; do
    if [[ -f "$candidate" ]]; then sources+=("$candidate"); fi
  done
  if (( ${#sources[@]} != 1 )); then
    echo "Expected exactly one .atto or .ores source for $expected" >&2
    exit 1
  fi
  source="${sources[0]}"
  "$oreslang_bin" "$source" > "$tmp/actual"
  diff -u "$expected" "$tmp/actual"
  echo "test: $(basename "$source") passed"
done

shopt -s nullglob
rejects=("$root"/tests/reject/*.{atto,ores})
(( ${#rejects[@]} )) || { echo "No rejection cases found" >&2; exit 1; }
for source in "${rejects[@]}"; do
  if [[ -f "${source%.*}.atto" && -f "${source%.*}.ores" ]]; then
    echo "Ambiguous rejection case: ${source%.*}" >&2
    exit 1
  fi
  expected="$(cat "${source%.*}.err")"
  if "$oreslang_bin" "$source" > "$tmp/rejected" 2>&1; then
    echo "unsafe program accepted: $source" >&2
    exit 1
  fi
  if ! grep -Fq -- "$expected" "$tmp/rejected"; then
    echo "unexpected diagnostic for $source" >&2
    cat "$tmp/rejected" >&2
    exit 1
  fi
  echo "test: reject/$(basename "$source") passed"
done
