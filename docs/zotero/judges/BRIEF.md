# Shared brief for Zotero-parity lanes (Folio Studio)

Mission: Folio Studio (Tauri v2 desktop app, Rust workspace in crates/, TS/Vite frontend in apps/desktop/src, MV3 extension in extensions/browser-capture) must match and surpass Zotero. Read docs/zotero/GAP_MATRIX.md (your lane's rows) and the relevant docs/zotero/research_*.md notes first.

## Hard rules
- Clean room: Zotero, its translators and most plugins are AGPL/GPL. Use the research notes for behavior only. Never copy Zotero code, translator code, regexes or pref keys from their sources. Do not fetch Zotero source to copy from.
- Permissive licenses only for any new dependency (cargo-deny + scripts/check-npm-licenses.mjs). Prefer no new deps.
- Local-first, no telemetry. Network calls to scholarly APIs go through scholarly_fetch.ts (desktop Rust proxy); connect-src has no outside hosts (test-enforced).
- No stubs, no placeholder UI, no "coming soon", no fabricated records or fake DOIs. Every control you add must work end to end. If you cannot finish something, leave it out and list it in your ledger as not done.
- Work ONLY in your worktree (given in your prompt) on its lane branch. Commit locally with clear messages ending with:
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Do NOT push, do not touch other worktrees, do not open PRs.
- Do not edit files that belong to another lane unless your prompt says so; keep shared-file edits (main_* registries, vite.config.ts layers, settings registries) small and additive to ease merging.

## Repo conventions that tests enforce (read the tests if unsure)
- localStorage only via local_store.ts (loadLocalJson/saveLocalJson/readLocal/removeLocal); new syncable folio_*_vN keys must be added to SUITE_REGISTRY (tests/unit/home_v2.test.ts).
- HTML: use html``/setHtml/rawHtml/safeUrl from html_util.ts; tests/unit/html_safety.test.ts ratchets raw innerHTML (baseline html_raw_baseline.json; refresh with `node --import ./tests/unit/register.mjs tests/unit/html_raw_scan.ts --write` only if you must, and prefer not adding raw writes). Inline style="" is ratcheted too (inline_style_baseline.json). Runtime CSS via style_sheets.ts, never createElement('style'). html`` drops booleans: use String(...).
- Clipboard via copy_text.ts. External links via open_external.ts openExternal(). doi.org links via doi_url.ts doiUrl(). Record ids via new_id.ts newId().
- User-triggered desktop commands via desktopStep() (bridge.ts) so failures are reported; silent invokeDesktop calls must be allow-listed in tests/unit/desktop_calls.test.ts. Every `.catch(() => {})` needs an explaining comment (silent_catch test).
- Vite layers: every new module must be listed in the right layer in vite.config.ts (tests/unit/vite_layers.test.ts fails on upward or unlayered imports). Keep every TS file under 1,000 lines.
- Sync: new op kinds added after v1.1 must return true from OpPayload::is_extension (go to opsx logs). OpPayload has #[serde(other)] Unknown.
- src-tauri is excluded from the cargo workspace and can't be cargo-checked on Linux without webkit (skip it, but keep code consistent; commands live in src-tauri/src/cmd_*.rs and are registered in generate_handler!).
- Text style in UI: plain sentence case, clear labels, accessible names, 24px targets.

## Verification before you finish
- From apps/desktop: `npx tsc --noEmit`, `npm run test:unit`, `npx vite build`. For Rust crates you touch: `cargo test -p <crate>` and `cargo clippy -p <crate>` (use CARGO_TARGET_DIR given in your prompt). Full e2e runs on CI; you may run a single targeted Playwright spec with PLAYWRIGHT_CHROME_PATH=/opt/pw-browsers/chromium... if a chromium path exists, but it's optional.
- Add unit tests (tests/unit/*.test.ts, node --test) for new logic; Rust unit tests for new Rust.
- Write a ledger docs/zotero/lanes/<lane>.md: each gap-matrix row you took, status (Done/Partial/Not done), files, tests, and honest notes.
- Final reply: under 400 words: what is done, what is not, test results, commit hashes.
