#!/usr/bin/env bash
set -euo pipefail

BIN="${1:-./target/release/folio-cli}"
if [[ ! -x "$BIN" ]]; then
  BIN="./target/debug/folio-cli"
fi

echo "==> [1/6] Classic Qiqqa X1 SHA-1 Fingerprint (no leading zero per byte)"
FP=$("$BIN" qiqqa-compat fingerprint --text "")
EXPECTED_FP="DA39A3EE5E6B4BD3255BFEF95601890AFD879"
test "$FP" = "$EXPECTED_FP" || { echo "FAIL: expected $EXPECTED_FP, got $FP"; exit 1; }
echo "    PASS ($FP)"

echo "==> [2/6] Qiqqa.pwds ReversibleEncryption AES-256-CBC 3-digit decimal roundtrip"
CT=$("$BIN" qiqqa-compat pwd --encrypt "qiqqa-library-secret-2026")
PT=$("$BIN" qiqqa-compat pwd --decrypt "$CT")
test "$PT" = "qiqqa-library-secret-2026" || { echo "FAIL: roundtrip mismatch"; exit 1; }
echo "    PASS (cipher len=${#CT} decimal digits)"

echo "==> [3/6] OCR WordList v3 (first-colon split + faked-word filter)"
WL_JSON=$("$BIN" qiqqa-compat parse-wordlist oracles/qiqqa-parity/fixtures/sample_wordlist_v3.txt)
COUNT=$(echo "$WL_JSON" | jq 'length')
FIRST=$(echo "$WL_JSON" | jq -r '.[0].text')
test "$COUNT" -eq 2 || { echo "FAIL: expected 2 words, got $COUNT"; exit 1; }
test "$FIRST" = "https://doi.org/10.1145/3534678.3539081:primary" || { echo "FAIL: colon split broken ($FIRST)"; exit 1; }
echo "    PASS ($COUNT clean words, URL colons preserved)"

echo "==> [4/6] Highlights zero-area tombstone drop"
HL_JSON=$("$BIN" qiqqa-compat parse-highlights oracles/qiqqa-parity/fixtures/sample_highlights.json)
HL_COUNT=$(echo "$HL_JSON" | jq 'length')
test "$HL_COUNT" -eq 2 || { echo "FAIL: expected 2 valid highlights, got $HL_COUNT"; exit 1; }
echo "    PASS ($HL_COUNT valid highlights; zero-area tombstone dropped)"

echo "==> [5/6] InCite Word MERGEFIELD cluster parser"
MF_JSON=$("$BIN" qiqqa-compat parse-mergefield "MERGEFIELD .wWw.9F12AB.wWw.QIQQA_CLUSTER.oOo.c42.oOo.ye2022.oOo.MainLib.xXx.Page.xXx.4.oOo.")
KEY=$(echo "$MF_JSON" | jq -r '.references[0].reference_key')
PAGE=$(echo "$MF_JSON" | jq -r '.references[0].attributes.Page')
test "$KEY" = "ye2022" && test "$PAGE" = "4" || { echo "FAIL: mergefield mismatch"; exit 1; }
echo "    PASS (cluster ref=$KEY, Page=$PAGE)"

echo "==> [6/6] BibTeXActionComments cleaner"
CLEAN=$("$BIN" qiqqa-compat clean-bibtex $'%QiqqaAction:AutoSniff\n@article{ye2022, title={FSRS}}')
test "$CLEAN" = "@article{ye2022, title={FSRS}}" || { echo "FAIL: dirty bibtex ($CLEAN)"; exit 1; }
echo "    PASS"

echo "ALL CLASSIC QIQQA GOLDEN PARITY GATES PASSED!"
