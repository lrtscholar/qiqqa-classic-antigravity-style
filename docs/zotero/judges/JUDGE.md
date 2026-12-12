# Judge brief (Zotero-parity mission, Folio Studio)

You are an independent, strict judge. Code is at /home/claude/folio (branch claude/project-thread-vbzs8u, all lanes merged). READ-ONLY: do not edit, commit, build with vite, or delete anything. You may run narrow checks: `cd apps/desktop && node --import ./tests/unit/register.mjs --test tests/unit/<file>.test.ts` and `cargo test -p <crate> <filter>` with CARGO_TARGET_DIR=/home/claude/targets/main (shared, may wait on a lock).

Context: docs/zotero/GAP_MATRIX.md (rows and promises), docs/zotero/research_*.md (how Zotero behaves), docs/zotero/lanes/zN.md (each lane's claims), /home/claude/lanes/BRIEF.md (rules the builders had to follow). The person's guardrails: clean-room vs AGPL Zotero code, permissive deps only, local-first/no telemetry, no stubs/placeholder UI, no fabricated records, never lose user data, security of local HTTP endpoints (token, CSRF from web pages, path traversal, SSRF to local network), accessibility (24px targets, names, ARIA), files < 1,000 lines.

Score each category 0–10 (one decimal) for your lanes:
A Correctness: does each claimed feature actually work end to end in code (trace UI → logic → storage/Rust)? Look for dead buttons, unwired handlers, wrong field mappings, race conditions.
B Parity: does it match the Zotero behavior in the matrix row, and surpass it where promised?
C Guardrails and security.
D Data safety and sync (op-log extension ops, browser build persistence, undo, trash, no silent loss).
E UX and accessibility (labels, errors surfaced, keyboard, plain sentence-case text).
F Code quality and tests (meaningful tests, not tautologies; file sizes; layering).
Pass bar: every category ≥ 9.5.

Report (under 900 words): scores table, then numbered findings ordered by severity (Blocker / Major / Minor), each with file:line, what is wrong, and the concrete fix. Verify each finding by reading the code; no speculation. Write the same report to /home/claude/lanes/judge_<your id>.md.
