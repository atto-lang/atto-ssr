#!/usr/bin/env bash
# Real emitted CIL -> Native AOT executable; not managed-only or host model.
set -euo pipefail
test "$#" = 1
root="$(realpath "$1")"
fixture="$(realpath "$(dirname "$0")/../tests/fixtures/handoff-kernel.atto")"
test "$(git hash-object "$fixture")" = 015f8b0f79aafa796a148d2adeff1574e8d6c491
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cd "$root"
project=compiler/Ores.Net.Compiler/Ores.Net.Compiler.csproj
dotnet run --project "$project" -c Release -- compile "$fixture" --out "$work/OresGenerated.dll"
test -s "$work/OresGenerated.dll"
printf 'pub fnc main(): int { return missing_name; }\n' > "$work/invalid.atto"
status=0
dotnet run --project "$project" -c Release -- compile "$work/invalid.atto" --out "$work/invalid.dll" >"$work/negative.log" 2>&1 || status=$?
test "$status" = 1
test ! -e "$work/invalid.dll"
test -s "$work/negative.log"
dotnet publish host/Ores.Net.NativeHost/Ores.Net.NativeHost.csproj -c Release -r linux-x64 -o "$work/native" "-p:GeneratedAssembly=$work/OresGenerated.dll" -warnaserror
binary="$work/native/oreslang-app"
test -x "$binary"
file "$binary" | grep -q 'ELF 64-bit'
test ! -e "$work/native/oreslang-app.runtimeconfig.json"
test ! -e "$work/native/OresGenerated.dll"
test "$(timeout 15s "$binary")" = 42
sha256sum "$fixture" "$work/OresGenerated.dll" "$binary"
echo 'PASS .NET Native AOT scalar handoff result=42 expected-reject=1'
