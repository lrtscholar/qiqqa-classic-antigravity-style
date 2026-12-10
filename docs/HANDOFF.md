# Folio Studio: handoff prompt for a new coding agent

Paste everything below the line into the new model as its first message. It assumes no prior context.

---

You are taking over active development of **Folio Studio**, an open-source, local-first desktop research library and reading studio. It is a clean-room successor to Classic Qiqqa. The owner (GitHub `lrtscholar`, called "Scholar" below) is a management researcher who uses the app daily, wants it to **surpass Zotero feature by feature**, and may commercialize it in about five years. Previous work was done by Claude agents working in parallel lanes. This document is your complete briefing: read it fully before touching code.

## 1. Access and setup

- Repository: https://github.com/lrtscholar/qiqqa-classic-antigravity-style (private). Your environment needs GitHub access to this repo (for Codex: connect GitHub and grant the repo to the Codex app; for a local CLI: `gh auth login` with a token that has `repo` and `workflow` scope).
- Clone and fetch every branch you will need:
  ```bash
  git clone https://github.com/lrtscholar/qiqqa-classic-antigravity-style.git folio
  cd folio
  git fetch origin release/v2.0 main claude/project-thread-vbzs8u
  ```
- Toolchain: Rust stable (CI uses `dtolnay/rust-toolchain@stable`), Node 22, npm. The Tauri shell in `apps/desktop/src-tauri` is **excluded from the Cargo workspace**; on Linux it needs `libwebkit2gtk-4.1-dev` to `cargo check`. CI checks it on Windows and macOS only.
- Never commit `apps/desktop/src-tauri/Cargo.lock` or `apps/desktop/src-tauri/gen/` (local build artifacts).

### Build and test commands
Rust workspace (repo root):
```bash
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
bash oracles/qiqqa-parity/verify_parity.sh ./target/release/folio-cli   # after: cargo build --release -p folio-cli
cargo deny check licenses       # license gate (deny.toml); advisories already fail on base for known transitive crates
```
Desktop frontend (`apps/desktop`):
```bash
npm ci
npm run typecheck          # tsc --noEmit
npm run test:unit          # node --test over tests/unit/*.test.ts (≈ 844 tests on the Zotero branch)
npm run build              # required before e2e
npm run test:e2e           # Playwright, 10 persona projects (see playwright.config.ts)
npx playwright test e2e/zotero_layout.spec.ts --project=mateo-novice   # run one spec/persona
npm run check:licenses
```
- If Playwright cannot download Chromium, point it at an installed Chrome: `PLAYWRIGHT_CHROME_PATH=/path/to/chrome`.
- The full e2e suite takes about an hour. Scholar's standing choice: **run long suites on GitHub CI from a pushed branch** and read the check results; run only targeted specs locally.
- Tauri shell: `cargo check --manifest-path apps/desktop/src-tauri/Cargo.toml` (Windows/macOS, or Linux with webkit2gtk). Installers: `cargo tauri build`.

### CI and releases
- `.github/workflows/ci.yml`: license gate + fmt + clippy; `cargo test` on Windows/macOS/Linux + 10k-doc bench + Qiqqa parity oracle; frontend typecheck/build/unit/10-persona e2e; Tauri `cargo check` on Windows and macOS. CI runs on pull requests.
- `.github/workflows/release.yml`: builds Windows `.msi` + NSIS `setup.exe` and macOS `.dmg` (aarch64 + x64). Trigger with **workflow_dispatch** and input `tag_name` (e.g. `v2.0.1`); tags containing `-` (e.g. `v2.0.1-rc.1`) are published as pre-releases. It tags the built commit (`--target $GITHUB_SHA`). Pushing tags directly has returned 403 for agents; dispatch works via `gh api -X POST repos/lrtscholar/qiqqa-classic-antigravity-style/actions/workflows/release.yml/dispatches -f ref=<branch> -f inputs[tag_name]=<tag>`.
- macOS arm64 runners sometimes cancel or queue for hours; re-run failed jobs rather than changing code.

## 2. What the product is

Rust workspace (21 crates under `crates/folio-*`: model, store (SQLite WAL), sync (op-log CRDT + encrypted LAN sync, SPAKE2 pairing), ingest, pdf, epub, search (Tantivy + vectors), ink, notes, canvas, srs (FSRS + Anki .apkg/AnkiConnect), citations (hayagriva/citationberg CSL, Crossref/OpenAlex), review (screening, PRISMA, meta-analysis), graph, publish (Typst), office (docx/IronCalc), ml, speech, import-qiqqa, import-zotero, app (StudioEngine facade, browser connector on 127.0.0.1:23119 with per-install token)) + `apps/cli` (`folio-cli`) + `apps/desktop` (Tauri v2 + TypeScript/Vite, ~60k+ lines in `src/`) + `extensions/browser-capture` (Manifest V3 browser extension). README.md describes every crate.

Feature domains already shipped in v2.0.0: Classic Qiqqa library + import, Reader v2 (citation/figure hover portals, smart jump, margin crop, split studio with named layouts, synced scroll, read-aloud, copy with provenance), Clipboard Stack (scholarly clipboard manager), Library v2 (BibTeX/RIS/CSL-JSON/nbib/EndNote import, DOI/ISBN/PMID/arXiv lookup, table view, nested tags, duplicate merge), Knowledge suites (Markdown vault, Notion-style DBs, Brainstorm JSON Canvas, Anki studio), Review lab (dual screening, full text, extraction, ROBINS-I, meta-analysis), Home dashboard (cards, heatmap, Notion to-do sync), Research copilot (local CPU models, grounded answers, jump to evidence), Journal Radar (OpenAlex pools, alerts), Theme Gallery (≈258 themes, 24 skins), 3D Shelf, browser build (IndexedDB + PWA), Deep OCR (opt-in local PaddleOCR-VL), LAN sync.

## 3. Branches, PRs and releases (state on 2026-12-10)

| Ref | State |
|---|---|
| `main` @ `9dd6be1` | = **v2.0.0** (released 2026-12-09, not a pre-release). |
| `release/v2.0` @ `a65c043` | Integration branch for all v2.x work. Version bumped to 2.0.1 (PR 49). 19 commits ahead of main. |
| Release **v2.0.1-rc.1** | Pre-release built from `release/v2.0` @ `a65c043` (run 48511842106). **Scholar is testing it.** |
| **PR 50** (draft) `claude/project-thread-vbzs8u` @ `baf0887` or later → `release/v2.0` | The Zotero parity mission (all P1 + P2 rows). Every lane and fix branch is merged into this one branch; there are no other unpushed branches. `release/v2.0` (incl. PR 49, the 2.0.1 bump) is already merged into it; after that merge 879 unit tests, tsc, vite build, cargo fmt and cargo test passed locally. The PR 50 description is the authoritative status list. See section 6. |
| **PR 51** `claude/project-thread-p7icbe` → `release/v2.0` | Adds this file as `docs/HANDOFF.md` (docs only). |
| `release/v1.1-integration`, v1.1.0-rc.1, rc.2 | **Obsolete.** v1.1 work shipped inside v2.0.0. Do not build v1.1 rc.2. |
| `claude/round23-polish` (PR 39, merged into v1.1-integration only) | **Not yet in release/v2.0** (verified: commit `617c268` cherry-picks cleanly onto release/v2.0). See next steps. |
| Other `claude/project-thread-*` branches | Fully merged into release/v2.0; safe to ignore. |

## 4. Guardrails (Scholar's standing rules; do not break them)

Product and licensing
- **Permissive licenses only** (MIT/Apache-2.0/BSD/ISC etc.), enforced by `cargo deny` and `npm run check:licenses`. No GPL/AGPL code.
- **Zotero, its translators and most Zotero plugins are AGPL/GPL: copy ideas and behavior only, never code.** Write clean-room implementations. Same for Arca UI, jawnpaper, Field Guide, Gelpen (reference only).
- **Do not bundle CSL style files** (CC BY-SA). Users install styles from a file, pasted XML or a URL.
- **Local-first, no telemetry, no cloud AI by default.** Model presets must be permissively licensed (e.g. default embed model `nomic-embed-text`, not Gemma-licensed EmbeddingGemma).
- **Never fabricate records** (v1.0.0 shipped fake seed DOIs; they were purged). No stubs: every feature must work.
- Keep Classic Qiqqa muscle memory (F1 Home, Shift+F1 Configuration). Looseleaf stays the default theme; the Zotero-familiar layout is optional and **off by default**. System fonts only; no trademarked theme names.
- The journal pool syncs only when the user presses Sync (no auto-fetch on open).

Code rules enforced by unit tests (they will fail your build if ignored)
- HTML: build markup with `html\`\`` from `html_util.ts`; raw `innerHTML` writes are ratcheted by `tests/unit/html_raw_baseline.json`; interpolated `href/src` need `safeUrl`; attribute booleans need `String(...)`.
- Inline `style=""` is ratcheted (`inline_style_baseline.json`); runtime CSS goes through `style_sheets.ts` (CSP forbids `<style>` elements and `blob:` scripts).
- localStorage only via `local_store.ts` (`loadLocalJson`, `saveLocalJson`, `readLocal`, `removeLocal`); new syncable `folio_*_vN` keys must be registered in `SUITE_REGISTRY`.
- Clipboard via `copy_text.ts`; external links only via `open_external.ts openExternal()`; doi.org links only via `doi_url.ts doiUrl()`; scholarly HTTP only via `scholarly_fetch.ts` (desktop Rust proxy; CSP `connect-src` has no outside hosts).
- User-triggered desktop calls use `desktopStep()` (bridge.ts) so failures are reported; silent `invokeDesktop` calls must be allow-listed in `tests/unit/desktop_calls.test.ts`. Every `.catch(() => undefined)` needs an explaining comment on the line above.
- Every TS file except `main.ts` stays under 1,000 lines; new modules must be listed in a vite layer (`vite.config.ts` manualChunks; `tests/unit/vite_layers.test.ts` bans upward imports). Keep `shell-core` under 500 kB. Changing layers can create circular chunks that crash boot.
- Rust: every `ureq` agent must set `TlsProvider::NativeTls` (use `folio_citations::native_tls()`); https panics otherwise. Sync ops added after v1.1 must return true from `OpPayload::is_extension` (they go to `opsx-<device>.zlog`).
- e2e audits (fixtures.ts) enforce WCAG AA (AAA 7:1 in `hc-*` themes), 24 px targets, named controls, ARIA roles, no text overlap, zero page errors.
- Cross-module contract `folio:clip` (window CustomEvent; `FOLIO_CLIP_EVENT`/`FolioClipDetail` in `clip_stack_core.ts`): senders dispatch with `cancelable: true`; the stack calls `preventDefault()` only once the clip is saved.

Process rules
- **Ask Scholar before** merging to `main`, tagging, or publishing any release (rc or final). Scholar tests every rc build before the final release.
- Work on feature branches; open PRs into `release/v2.0`; never force-push shared branches.
- Quality bar: **an independent review must score every category ≥ 9.5/10 with zero blockers** before a lane or release is called done. Scholar prefers extra fix rounds over shipping at a lower score.

## 5. Working method Scholar likes

1. Split work into **parallel lanes** by area, each on its own branch with a ledger file (`docs/zotero/lanes/zN.md` or `docs/parity/lanes/*.md`) listing rows, status, files and tests.
2. Each lane gets its **own independent judge**: a separate reviewer pass (a fresh agent/session that did not write the code) scoring categories such as correctness, guardrails, tests, UX/accessibility, code quality, security, and listing blockers/majors/minors with file:line evidence.
3. Fix rounds until every category ≥ 9.5. Then **persona audits** (the 10 Playwright personas: elena-veteran, marcus-vim, priya-reviewer, samira-night-stylus, toby-historian, mateo-novice, kenji-meta, hannah-qualitative, arthur-low-vision, chloe-pi) and a **final whole-merge judge**.
4. Build an rc with release.yml, send Scholar the release link, wait for approval, then merge to main and publish the final release.
5. Report in plain language: what changed, the judge scores, and what Scholar needs to do.

## 6. Done / in progress / queued

### Done
- v2.0.0 shipped (all 11 v2.0 parity domains + Scholarly Clipboard Manager; ledgers in `docs/parity/`).
- Post-2.0.0 waves 1–2, lane C OA-PDF follow-ups, Home layout fixes, version bump → `release/v2.0` @ `a65c043`; v2.0.1-rc.1 built.
- Zotero research and gap matrix on the PR 50 branch: `docs/zotero/GAP_MATRIX.md` (the plan), `research_connector.md`, `research_desktop.md`, `research_plugins.md` (behaviour studies), `MCP.md`, `csl_probe.md` (re-run real CSL styles locally), and `docs/zotero/judges/` with **BRIEF.md (rules every builder follows), JUDGE.md (rubric: categories A–F, pass = every category ≥ 9.5)** and every judge report through round 4. Reuse BRIEF.md and JUDGE.md verbatim for your own builder and judge passes. Scholar chose to **build every P1 and P2 row**.
- Zotero lanes built and merged into the PR 50 branch (ledgers in `docs/zotero/lanes/z1.md`…`z8.md`):
  - **Z1 Connector batch capture**: multi-item picker, 13 clean-room adapters (EBSCOhost classic + research.ebsco.com, PubMed, arXiv, JSTOR, ProQuest, Web of Science, Scopus, Google Scholar, ScienceDirect, Atypon family, SpringerLink, SSRN), COinS/unAPI/Signposting fallbacks, paced in-session PDF download with %PDF check and "needs your click" queue, token-protected endpoints (saveItems, saveAttachment, updateSession, sessionProgress, checkExisting, proxies, collections), opt-in EZproxy/OpenAthens learning.
  - **Z2 Library model**: nested collections (extension sync ops), Unfiled / Duplicates / Retracted / Trash (restore, auto-empty) views, Crossref retraction check, 27 CSL item types with creator roles, 20 columns, coloured/emoji tags, related items.
  - **Z3 Attachments**: several attachments per item (stored, linked, snapshot; synced), rename from template, Find Full Text (OpenAlex → Unpaywall…), web snapshots.
  - **Z4 Citing**: user-installed CSL styles (file/paste/URL), hayagriva rendering, Create Bibliography dialog, Quick Copy, stable pinned citekeys, auto-export, pull-export and CAYW endpoints (pandoc/latex/biblatex/natbib/typst/mmd/scannable-cite), .aux/Markdown manuscript scan, linter additions.
  - **Z5 Reader sidebar**: annotations/pages/outline/references tabs, import PDF annotations, save and print PDF with annotations (lopdf, desktop), add-to-note, translate selection with the local model.
  - **Z6 Search and integrations**: quick-search modes incl. "Everything", advanced condition builder, RSS/Atom feeds, OpenURL, local HTTP read API and an MCP server (`apps/cli/src/mcp.rs`).
  - **Z7 Switching**: lossless Zotero import (collections, all fields, creator roles, notes, annotations, linked files, citekeys, saved searches, related items; reads a private copy of `zotero.sqlite`; per-field hashes protect Folio edits on re-import) and the optional **Zotero-familiar three-pane layout** (Configuration › Appearance › Layout; off by default).
  - **Z8 Follow-ups**: save into a collection from the connector, proxy reopen offer, Recently read / My publications, "Not duplicates" list, preprint → published upgrade, CSL in InCite.
  - Judge rounds 1–4 and fix rounds 1–4 completed. **J1 (Z1 + Z3) PASS** in round 4; **J4 (Z6 + Z7) PASS** in round 3. J2 (Z2) scored 9.4 in category A in round 4; its three findings were fixed in `d60cf1f`. J3 (Z4 + Z5) scored 8.3–9.5 in round 4 (weakest: CSL title casing); all nine findings were fixed in `3355a6f`. Citations now render through a **patched, vendored hayagriva in `vendor/hayagriva`** (see VENDORED.md there). Earlier CI failures (persona e2e contrast/toolbar tests, a rustfmt check) were fixed; 63 previously failing persona tests pass locally.

### In progress (pick up here)
- **Judge round 5 for Z2 (library model) and Z4 + Z5 (citing and reader)**: their round-4 findings are fixed but not yet re-judged. The J3 round needs the adversarial CSL probe (setup in `docs/zotero/csl_probe.md`). Known limit to accept, not fix: with `by-cite` disambiguation one author can appear as "J. Smith" and "Smith" in one citation, as CSL specifies.
- **CI on PR 50 head `baf0887` or later** had not finished at handoff. CI uses stable Rust 1.100, which has clippy lints the earlier sandbox (1.97) lacked (e.g. `chunks_exact_to_as_chunks`, already fixed): read the "License Gate & Rust Lint" job log and fix whatever it reports. Confirm it is green, especially the persona e2e suite and the Windows/macOS "Tauri v2 Desktop Shell Check" (the only compile check for new Tauri commands such as `cmd_collections.rs` and `cmd_attachments.rs`).
- Scholar testing **v2.0.1-rc.1**.

### Queued (not started)
- Port **PR 39 / commit `617c268`** ("Round 23 polish": backup dialog focus, stale `*.json.tmp` cleanup, middle/modifier-click links through openExternal incl. auxclick, refuse http(s) URLs with userinfo) into `release/v2.0` via a small PR (it cherry-picks cleanly).
- Next-wave notes from the v2.0 thread: refocus the toolbar "More" button when focus was on it during a re-layout (also on early-exit paths); clear `st.selectedJournalIssn` when a preset is clicked (`journal_alerts_wiring.ts`); `splitChordList` should flag pieces that normalise to empty ("Ctrl+Shift F1" binds bare F1); cheaper memo key than JSON of read/dismiss lists; two identical saved views both get `aria-current`; flaky CI: idle-slice p95 on slow runners, `arthur-low-vision home.spec.ts:8` toolbar overflow, `classic.spec.ts:55` BibTeX Sniffer.
- Known partials from lane ledgers: Z1 EBSCO/other adapters untested on live sites; proxy reopen untested on a live proxy; Z5 author filter in annotations sidebar not done, thumbnails partial (rotate/delete pages); Z5 export with annotations desktop-only; Z3 snapshots don't inline CSS `url()` assets or cross-origin stylesheets; Z6 feeds partial in the browser build; .apkg/AnkiConnect never tested against a live Anki; Deep OCR untested against a real model; reader: rotated highlight overlays and e2e for 180/270° pages; Theme Gallery: `.fks-btn-xs`/`.word-mini-btn` may be < 24 px, split `qiqqa_classic.css`.
- P3 rows needing Scholar's decision first (do not start without asking): group libraries / hosted sync, Word and LibreOffice live-citation plugins + Google Docs, a plugin system (an automation layer first), WebDAV file sync.
- Submission Desk third panel (per-manuscript check history, key `folio_submission_history_v1`) is on hold.

## 7. Next steps, in order

1. `git fetch` and read: `README.md`, `docs/zotero/GAP_MATRIX.md`, every `docs/zotero/lanes/z*.md`, the PR 50 description (`gh api repos/lrtscholar/qiqqa-classic-antigravity-style/pulls/50`), and `docs/parity/PARITY_AUDIT_LEDGER.md`.
2. Ask Scholar whether **v2.0.1-rc.1** tested well. If yes and Scholar approves: open a PR `release/v2.0` → `main`, merge it after CI is green, then dispatch release.yml from `main` with `tag_name=v2.0.1`. If Scholar reports bugs: fix on a branch → PR into `release/v2.0` → independent review ≥ 9.5 → build `v2.0.1-rc.2` and send the link.
3. Port PR 39 (`617c268`) into `release/v2.0` (small PR; run unit + Rust tests).
4. On `claude/project-thread-vbzs8u` (head `baf0887` or later): check CI, fix anything red, then run **judge round 5** for Z2 and Z4 + Z5 using `docs/zotero/judges/JUDGE.md` (every category ≥ 9.5, zero blockers). Run the judge as a separate, fresh session that did not write the code, and save its report as `docs/zotero/judges/judge_J2r5.md` / `judge_J3r5.md`. Fix and re-judge until both pass. Watch CSL title casing closely (CSL 1.0.2 `text-case="title"`: English only, stop words lowercase except first/last/after a colon, keep all-caps and mixed-case words and `<span class="nocase">`).
5. Keep the PR 50 branch current: whenever `release/v2.0` moves, merge it into `claude/project-thread-vbzs8u` (never rebase), resolve conflicts keeping both sides, and rerun typecheck, unit, Rust tests and targeted e2e (`zotero_layout`, `library_model`, `reader_v2`, `home`).
6. Push, let CI run the full persona suite and the Windows/macOS Tauri check (src-tauri commands such as `cmd_collections.rs` and `cmd_attachments.rs` were written without a local compile). Fix every failure.
7. Run persona audits and a **final whole-merge judge** over PR 50. When every category ≥ 9.5, mark PR 50 ready, and **ask Scholar** before merging it into `release/v2.0`.
8. After merging, bump the version (e.g. 2.1.0; the bump touches the same ~12 files PR 44/49 touched: package.json, tauri.conf.json, Cargo manifests, lockfile entries), build `v2.1.0-rc.1` with release.yml (ask first), and send Scholar the link to test. Only after approval: merge to main and publish v2.1.0.
9. Then work the queued items above, and propose the next round of "surpass Zotero" ideas (e.g. live tests of the database adapters with Scholar's institutional login, the P3 rows) for Scholar to prioritise.

## 8. How to talk to Scholar
Plain, short, outcome-first messages. Say what changed, the scores, and what Scholar must do (with links). Ask before anything irreversible (merges to main, tags, releases, deleting branches or data). Never claim a test passed unless you ran it; say what you could not verify.
