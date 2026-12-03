# Classic Qiqqa Parity Oracle Suite (`oracles/qiqqa-parity`)

This directory houses deterministic golden parity tests verifying clean-sheet behavioral equivalence
with Classic Qiqqa (`jimmejardine/qiqqa-open-source`, commit `0c64ce6` / v83) across legacy file
formats, fingerprinting, encryption, OCR reading, Brainstorm conversion, and InCite fields.

It follows the 3-tier `erkamyaman/rust-anything` parity verification strategy documented in Phase 1:

- **Tier 1 (Unit & Golden Fixtures — CI-gated on Linux/macOS/Windows):**
  Runs `folio-cli qiqqa-compat` against checked-in golden Classic Qiqqa fixtures and verifies exact
  output equality (`verify_parity.sh`).
- **Tier 2 (Real Upstream Legacy Artifacts):**
  Validates live parsing of `Qiqqa/SampleMaterial/FinanceSample.brain` (MS-NRBF -> `obsidianmd/jsoncanvas` 1.0)
  and `Qiqqa/DocumentLibrary/Library.Template.s3db`.
- **Tier 3 (Optional Windows Mono/.NET Side-by-Side Differential Harness):**
  Allows running identical test inputs against a compiled Classic Qiqqa reference harness on Windows
  to assert byte-for-byte parity on `StreamFingerprint`, `ReversibleEncryption`, `WordList` v3,
  and `PDFHighlightList` tombstone filtering.

## Covered Classic Qiqqa Edge Cases
1. `StreamFingerprint` variable-length `X1` SHA-1 (no leading zeros on bytes `< 0x10`).
2. `ReversibleEncryption` (`Qiqqa.pwds`) AES-256-CBC PKCS7 3-digit zero-padded decimal wire format.
3. Highlight zero-area tombstone dropping (`{"P":1,"L":0,"T":0,"W":0,"H":0,"C":1}`).
4. OCR `WordList` v3 double-newline / first-colon splitting + `*QiqqaOCRFailedFakedWord.{0,1,2}*` filtering.
5. `BibTeXActionComments` directive stripping.
6. InCite Word `MERGEFIELD .wWw.<hash>.wWw.QIQQA_CLUSTER.oOo....` cluster parsing.
7. Intranet `Qiqqa.LibraryMetadata.s3db` Issue #145 stub-DB guard (`<6 KB` stub `Qiqqa.library`).
8. `.brain` MS-NRBF CentreX/CentreY -> JSONCanvas 1.0 top-left conversion.
