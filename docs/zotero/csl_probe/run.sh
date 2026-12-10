#!/usr/bin/env bash
# Re-runs the official-style probe: renders docs/zotero/csl_probe/items.json and clusters.json
# with ten official CSL styles and writes one text file per style.
#
# Usage: docs/zotero/csl_probe/run.sh [output-dir]
# The styles are downloaded into a temporary folder and never copied into the repository
# (the official CSL styles are CC BY-SA). Needs cargo and curl.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo="$(cd "$here/../../.." && pwd)"
out="${1:-$(mktemp -d)/csl-probe-out}"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

styles=(apa chicago-author-date chicago-notes-bibliography modern-language-association ieee
  american-medical-association nlm-citation-sequence elsevier-harvard
  academy-of-management-review american-political-science-association)

mkdir -p "$work/styles" "$work/probe/src" "$out"
for s in "${styles[@]}"; do
  curl -fsSL "https://raw.githubusercontent.com/citation-style-language/styles/master/$s.csl" -o "$work/styles/$s.csl"
done

cat > "$work/probe/Cargo.toml" <<TOML
[package]
name = "csl-probe"
version = "0.1.0"
edition = "2024"
publish = false

[dependencies]
folio-citations = { path = "$repo/crates/folio-citations" }
serde_json = "1"

[workspace]
TOML
cp "$here/probe_main.rs" "$work/probe/src/main.rs"
cargo build --quiet --release --manifest-path "$work/probe/Cargo.toml" --target-dir "$work/target"

for s in "${styles[@]}"; do
  "$work/target/release/csl-probe" "$work/styles/$s.csl" "$here/items.json" "$here/clusters.json" > "$out/$s.txt"
done
echo "Wrote $out"
