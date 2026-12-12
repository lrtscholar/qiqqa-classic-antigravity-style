# Research Brief independent review, round 3

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 9.0 |
| B Lane promises | 9.2 |
| C Guardrails and security | 9.6 |
| D Data safety and sync | 9.0 |
| E UX and accessibility | 9.5 |
| F Code quality and tests | 9.4 |

**Fail. Zero blockers, two major findings.** I reviewed `9d5cb04` against `58e3b46`, the Research Brief ledger and both prior reviews. Each category must reach 9.5. Source paths below start in `apps/desktop/src/`.

1. **Major. Export can cite a permanently deleted library record.** `research_brief.ts:240–255,322–324,359–365,389–417`, `main_research.ts:234–249`, `research_brief_core.ts:95–104,173–181,189–204`. I linked a checked entry to an imported record in A. With catalog notifications suppressed in A, B permanently deleted the paper through Library. I confirmed its absence in IndexedDB before opening Export in A. Both Copy and the downloaded CSL-JSON still contained S1 while the preview promised to exclude unavailable records. In a separate run, I disabled only BroadcastChannel and deleted the paper after preview. Save to Notes persisted the original Markdown with three links to the missing record and no warning. With normal notifications or after reloading, the paper appeared as unavailable and CSL omitted it.

   The project comparison leaves the mounted catalog unchecked. Validate relevant saved catalog rows and file identities at preview and again before every output. Use the persisted browser snapshot or source checks in `browser_library.ts:79–92,119–124`. Invalidate a changed preview, offer a refresh, label unavailable sources and exclude them from CSL. Cover missed notifications before and after preview.

2. **Major. A failed project read can produce an empty substitute brief.** `research_project.ts:202–213`, `local_store.ts:171–183,209–235`, `research_brief.ts:250–255,322–335,389–417`. I saved an inbox response, reloaded and verified it on Review. I then made reads of the project key throw. Export presented “My research” with zero entries. Copy handed the blank version to the mock clipboard and reported success. The original response remained in storage. In another run, removing the key from a second disposable tab before opening Export let Save to Notes persist the same blank fallback.

   The default and saved inbox share an ID. Repeated fallback reads therefore pass the snapshot check. Use a validated read that distinguishes a genuinely new inbox from a failed read or missing previously saved library. Disable output and offer recovery if the project cannot be verified. Test the persisted inbox across reload, including denied reads, missing keys and invalid data.

## Verification

All 40 targeted Node checks passed across Brief, Studio, bundle archive, CSL and knowledge Markdown. All eight existing Brief Chrome cases passed at 1024×576 in high contrast, including withdrawn checks, delayed project events, conflict recovery, Home tasks, claim navigation and paired equality signs in Notes.

I ran 12 additional serial probes at 1366×768 with a narrow 385-pixel check. Seven passed, four reproduced the findings above and one showed stale CSL with inconclusive download timing. The repeat confirmed the downloaded bytes. Passing probes covered project switches, queued and detached previews, quota retry, preservation of unrelated edits, all five responses during conflicts, deleted link cleanup, scientific prose and narrow-screen audits. No page errors or external requests occurred in these probes.

I used the supplied production preview and disposable Chrome profiles. Copy used a mock clipboard. I did not build, run full suites or test native dialogs or sync across devices.
