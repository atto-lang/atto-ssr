#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
# The private checkout and launcher may never be redirected through a .work
# symlink. Check this BEFORE deleting an old launcher or opening compiler data.
if [[ -L "$root/.work" ]]; then
  echo "compiler work directory must not be a symlink" >&2
  exit 65
fi
mkdir -p "$root/.work"
if [[ "$(cd "$root/.work" && pwd -P)" != "$root/.work" ]]; then
  echo "compiler work directory resolves outside repository" >&2
  exit 65
fi
# A failed build in a valid owned work directory must not leave an old launcher.
rm -f "$root/.work/ores"
# Preserve all internal whitespace so split/multi-line fingerprints fail
# admission rather than silently becoming a different valid 40-hex identity.
revision="$(cat "$root/compiler.lock")"
expected_tree="$(cat "$root/compiler-tree.txt")"
if [[ ! "$revision" =~ ^[0-9a-f]{40}$ || ! "$expected_tree" =~ ^[0-9a-f]{40}$ ]]; then
  echo "compiler revision and tree must be full Git SHAs" >&2
  exit 65
fi
source_dir="$root/.work/compiler"
mkdir -p "$root/.work"
if [[ -L "$source_dir" ]]; then
  echo "compiler path must not be a symlink" >&2
  exit 65
fi
if [[ ! -e "$source_dir" ]]; then
  # Fetch the verified public compiler revision directly. The migrated SSR
  # repository does not carry the historical compiler-mirror branches.
  checkout="$(mktemp -d "$root/.work/compiler.XXXXXX")"
  trap 'rm -rf -- "$checkout"' EXIT
  git -C "$checkout" init -q
  git -C "$checkout" fetch --no-tags --depth=1 https://github.com/atto-lang/atto-source.java.git "$revision"
  git -C "$checkout" checkout -q --detach "$revision"
  mv "$checkout" "$source_dir"
  trap - EXIT
fi
if [[ "$(git -C "$source_dir" rev-parse --show-toplevel)" != "$(cd "$source_dir" && pwd -P)" ]]; then
  echo "compiler path must be its own Git checkout" >&2
  exit 65
fi
# Tree identity alone is insufficient: two different Git commits can share
# the exact same tree while carrying different provenance/review identities.
if [[ "$(git -C "$source_dir" rev-parse HEAD)" != "$revision" ]]; then
  echo "compiler HEAD does not match compiler.lock; preserving checkout" >&2
  exit 65
fi
if [[ "$(git -C "$source_dir" rev-parse 'HEAD^{tree}')" != "$expected_tree" ]]; then
  echo "compiler source tree does not match compiler-tree.txt; preserving checkout" >&2
  exit 65
fi
if [[ -n "$(git -C "$source_dir" status --porcelain --untracked-files=all)" ]]; then
  echo "compiler checkout must be clean; preserving local changes" >&2
  exit 65
fi
mvn -B -ntp -q -f "$source_dir/pom.xml" -DskipTests clean package dependency:build-classpath \
  -Dmdep.outputFile="$root/.work/classpath.txt"
launcher="$(mktemp "$root/.work/.ores.XXXXXX")"
trap 'rm -f "$launcher"' EXIT
cat > "$launcher" <<'RUNNER'
#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
classpath="$root/.work/compiler/target/classes:$(cat "$root/.work/classpath.txt")"
exec java --enable-native-access=ALL-UNNAMED \
  -Dpolyglot.engine.WarnInterpreterOnly=false -cp "$classpath" \
  dev.oreslang.launcher.OresMain "$@"
RUNNER
chmod +x "$launcher"
mv -f "$launcher" "$root/.work/ores"
echo "compiler ready: bash scripts/test.sh"
