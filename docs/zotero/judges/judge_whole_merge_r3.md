# Zotero parity whole-merge review · Round 3

Reviewed PR #50 at `58b79159d8a6e8a221f7629bc4a99e7c5a436d87` against `release/v2.0` at `a65c043`.

| Category | Score |
|---|---:|
| A Correctness | 9.0 |
| B Parity | 9.1 |
| C Guardrails and security | 9.6 |
| D Data safety and sync | 9.3 |
| E UX and accessibility | 9.3 |
| F Code quality and tests | 9.5 |

**Verdict · Further fixes required.** Three majors and zero blockers. Round 2’s specific failures are addressed. The expanded citation source exposed a record identity error, and two other workflows still use the initial library page as their complete source.

## Findings

1. **Major · CAYW can format and return a different paper when citekeys collide.** `apps/desktop/src/cayw_picker.ts:27–32` discards the document ID when building a pick. `apps/desktop/src/cayw_core.ts:178–182` resolves the key to the last matching paper in the snapshot. The database permits duplicate citekeys at `crates/folio-store/src/schema.rs:36`, and the Zotero importer preserves them at `crates/folio-import-zotero/src/merge.rs:291`. I searched by title and selected paper `picked`, then the rendered record lookup returned `other`. The `selected=1` route uses the same pick representation. Carry document IDs through selection and rendering. Give colliding CSL entries distinct request-local identities, and report ambiguity in formats that can encode only library citekeys.

2. **Major · Raw connector saves miss duplicates outside the first 500 records.** `apps/desktop/src/connector_receiver.ts:85–101,126–137` checks raw RIS, BibTeX, CSL-JSON and PubMed records against the current window or a bounded bootstrap response. `crates/folio-app/src/connector_hub.rs:715–750` delegates raw matching to that path and performs the native match only for structured items. `extensions/browser-capture/background.js:155` sends raw records through this route. In a 501-record probe the shipped matcher missed the older record with the same DOI using the window and found it using the complete fixture. Use the pinned library’s native identity records for the save-time check, preserving the existing duplicate-mark behavior and the binding to an existing paper.

3. **Major · Manuscript scan reports older references as missing and tags against a changing view.** `apps/desktop/src/main_cite.ts:138–152` passes the current document array to the scan and later finds papers to tag in whatever array is then visible. `apps/desktop/src/manuscript_scan_ui.ts:31–34` labels absent keys missing. The 501-record probe confirmed a valid `@older2020` moved from Missing to Found when the complete source was supplied. Load the complete library before opening the scan, resolve tag targets by exact identity in that library or clearly prevent tagging after a switch, and propagate the saved-search write result at `manuscript_scan_ui.ts:109–116` before reporting success.

## Verification

- Independently ran 92 focused Node 22 tests across connector capture, citation/export, Zotero import, layout, library model, Everything search and frontend guardrails. All passed. Separate read-only reproductions exercised the three findings.
- Traced the committed Zotero import through optional sidecar failure, manual attachment-list export and truthful preference counters. Verified native pull URLs resolve their named vault while another vault is open.
- Traced explicit library switches taking precedence over passive refreshes and same-library retention of older selected or open papers. A missing bound reader displays its unavailable state instead of showing a different paper. The regression fixtures exercise watch refresh during library creation and the reader’s behavior after trashing the retained record.
- The integration run was in progress during review. License lint and Linux core had passed. [GitHub CI](https://github.com/lrtscholar/qiqqa-classic-antigravity-style/actions/runs/48605271177)
