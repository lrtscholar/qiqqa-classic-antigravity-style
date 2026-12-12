# Whole-merge review · Round 7

Reviewed PR 50 at `3d6d7db` against `release/v2.0` at `a65c043`.

| Category | Score |
|---|---:|
| A Correctness | 9.4 |
| B Parity | 9.6 |
| C Guardrails and security | 9.7 |
| D Data safety and sync | 9.4 |
| E UX and accessibility | 9.5 |
| F Code quality and tests | 9.6 |

**Verdict · Further fix required.** One major finding and zero blockers.

**Major · An unrelated title save can commit a rejected raw BibTeX draft.** The review exercised the native save function with controlled responses. An explicit raw edit failed, then a separate title edit succeeded and wrote the rejected raw text. `main_shell_actions.ts:197–229` reads the override from local extras and sends it with any bibliography change. Send `bibtexRaw` for explicit raw edits. The native command preserves existing BibTeX when given `null`.

All 76 focused Node 22 tests passed. Independent probes confirmed that tag-only saves preserve newer native bibliography and reading metadata, failed title edits stay out of subsequent tag saves, and mixed edits retain unrelated values returned by native IPC. The documented live connector, desktop CSL, per-page PDF, and browser feed and indexing limits remain. The hosted matrix runs separately.
