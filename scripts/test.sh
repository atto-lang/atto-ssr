#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
oreslang_bin="${ORESLANG_BIN:-$root/.work/ores}"

bash "$root/scripts/audit.sh"
bash "$root/scripts/check.sh"

cd "$root"
tmp="$(mktemp -d "${TMPDIR:-/tmp}/ores-ssr.XXXXXX")"
trap 'rm -rf "$tmp"' EXIT

# Inventory from the source side too. New tests must never silently stop at
# --check because their expected output was omitted. The old harness uses
# ores.std/testing, which the pinned compiler can check but cannot link.
shopt -s nullglob
for source in tests/*.{atto,ores}; do
  if [[ -f "${source%.*}.expected" ]]; then continue; fi
  if [[ "$source" == tests/test_std_harness_regressions.ores &&
        "$(git hash-object -- "$source")" == 990cc19b04235856724319238d2842e0d412fb91 ]]; then
    echo "check only: $source (pinned compiler cannot link ores.std/testing)"
    continue
  fi
  echo "Missing .expected output for $source" >&2
  exit 1
done

outputs=("$root"/tests/*.expected)
(( ${#outputs[@]} )) || { echo "No render contracts found" >&2; exit 1; }
for expected in "${outputs[@]}"; do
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
