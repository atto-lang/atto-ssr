#!/usr/bin/env bash
# Public compiler candidate inputs must already be built and pinned by caller.
# Scope: same scalar fixture in native machine code, NOT SSR/RPC compiler parity.
set -euo pipefail
test "$#" = 2
backend="$1"
compiler="$(realpath "$2")"
test -x "$compiler"
fixture="$(realpath "$(dirname "$0")/../tests/fixtures/handoff-kernel.atto")"
test "$(git hash-object "$fixture")" = 015f8b0f79aafa796a148d2adeff1574e8d6c491
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cp "$fixture" "$work/main.atto"
printf 'pub fnc main(): int { return missing_name; }\n' > "$work/invalid.atto"
cd "$work"
case "$backend" in
 llvm)
  "$compiler" main.atto -o guest.ll --emit-llvm
  for opt in 0 2; do
   clang -x ir "-O$opt" -o "guest$opt" guest.ll
   readelf -h "guest$opt" | grep -q 'Class:.*ELF64'
   status=0; timeout 15s "./guest$opt" || status=$?
   test "$status" = 42
   sha256sum "guest$opt"
  done
  clang -x ir -O1 -fsanitize=address,undefined -o guest-sanitized guest.ll
  status=0; timeout 15s ./guest-sanitized || status=$?
  test "$status" = 42
  if "$compiler" invalid.atto -o invalid.ll --emit-llvm >negative.out 2>negative.err; then exit 1; fi
  test ! -e invalid.ll
  grep -q E_UNBOUND negative.err
  sha256sum guest.ll
  ;;
 cranelift)
  "$compiler" emit-object main.atto >guest.o
  readelf -h guest.o | grep -q 'Type:.*REL'
  cat >host.c <<'EOF'
#include <stdint.h>
extern int32_t oreslang_scalar_entry(int64_t, int64_t, int64_t, int64_t, int64_t*);
int main(void) {
  int64_t result = -1;
  return oreslang_scalar_entry(0,0,0,0,&result) == 0 && result == 42 ? 0 : 1;
}
EOF
  clang -Wall -Wextra -Werror host.c guest.o -o guest
  timeout 15s ./guest
  status=0; "$compiler" emit-object invalid.atto >invalid.o 2>negative.err || status=$?
  test "$status" -gt 0 && test "$status" -lt 126
  test ! -s invalid.o && test -s negative.err
  sha256sum guest.o guest
  ;;
 forge)
  "$compiler" emit-call-asm x86_64 main.atto >guest.s
  test -s guest.s
  cat >host.cpp <<'EOF'
#include <cstdint>
extern "C" std::int64_t oresforge_entry();
int main(){return oresforge_entry()==42 ? 0 : 1;}
EOF
  clang++ -std=c++20 -Wall -Wextra -Werror guest.s host.cpp -o guest
  timeout 15s ./guest
  status=0; "$compiler" emit-call-asm x86_64 invalid.atto >invalid.s 2>negative.err || status=$?
  test "$status" = 1
  test ! -s invalid.s && test -s negative.err
  sha256sum guest.s guest
  ;;
 *) exit 2;;
esac
sha256sum "$fixture" "$compiler"
echo "PASS native scalar handoff fixture backend=$backend result=42 expected-reject=1"
