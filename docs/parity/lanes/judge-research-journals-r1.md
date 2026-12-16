# Independent Journal Radar review, round 1

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 8.8 |
| B Parity and lane promises | 9.2 |
| C Guardrails and security | 9.9 |
| D Data safety and sync | 6.8 |
| E UX and accessibility | 8.0 |
| F Code quality and tests | 9.2 |

**Fail. One blocker and five major findings.** I reviewed `79d22be` against `58e3b46`, including `84060ad`. The new search and cache logic passed my checks. The following issues are in inherited paths exercised by the integrated journals workflow. Paths are relative to `apps/desktop/src`.

1. **Blocker — changing sort in another tab silently deletes saved work.** I opened Journal Radar in two tabs, starred an article and saved a view in A, then confirmed both in shared storage from B. Changing only B’s sort to rank erased both. Reloading A confirmed zero stars and zero views. `journal_alerts.ts:44` retains the editable snapshot from `journal_pool_state.ts:433–445`. Storage events at lines 269–278 invalidate the read cache only. `journal_alerts_wiring.ts:99–102` writes the whole stale snapshot through `journal_pool_state.ts:232–238`. Serialize all journal writes, including sync completions, and apply each intended edit to fresh state. Test both windows through reload.

2. **Major — a rejected save reports success.** I denied writes only to `folio_journal_alerts_v10`. Save current view displayed “Saved” and showed the view in the rail. Storage had no saved view. `journal_pool_state.ts:237–238` ignores the boolean from `local_store.ts:112` and still writes the query. `journal_alerts_wiring.ts:271–289` announces success unconditionally. Propagate failure, retain the pending edit with a retry action and confirm only durable saves.

3. **Major — typing still blocks the UI.** With 1,200 short records matching “memory”, six real keystrokes took 445–531 ms each from input capture to bubbling in Arthur’s Chrome viewport. Marcus’s synthetic input events took 345–458 ms. `journal_alerts_wiring.ts:72–81` rebuilds the panel on every input. `journal_alerts_view.ts:39–46,62,315–329` normalizes histories again and emits every matching card. Keep controls mounted, reuse cached sets and render a bounded window of results with keyboard navigation. Measure production input latency alongside the pure filter.

4. **Major — an active keyword preset can show unrelated results.** With “brisk” in search, saving “institutions” marked that preset current with one new match. Only the brisk paper appeared. Clearing search showed the correct paper. `journal_saved_views.ts:54–59` keeps prior search text. `journal_pool_filter.ts:171–178` silently substitutes that text for the preset keyword while `journal_preset_counts.ts:43–52` uses the keyword. Clear the stale query on open and apply any subsequent search within the preset.

5. **Major — keyboard actions can affect the wrong target or lose focus.** After focusing an article, I focused Sync and pressed X. The previous article disappeared. In Starred, S on the first of two cards moved focus to the document body. `journal_triage.ts:114–148` uses the last DOI across the container and hands off focus only for X. Scope shortcuts to the active card, restore the next surviving card after any removal and preserve control focus across redraws.

6. **Major — four filter controls lack accessible names.** Chrome exposed unnamed comboboxes for status, year, citations and sort at `journal_alerts_view.ts:123,131,137,144`. Give each a stable label and test by role and name.

**Verification.** Node 22 passed 47/47 journal tests serially. Indexed filtering p95 was 0.33–0.56 ms, pre-index median 0.41 ms and idle-slice p95 3.7 ms. All 1,528 independent scan/index comparisons agreed across two pool orders, punctuation and cache turnover. All six existing Chrome cases passed across Mateo, Marcus and Arthur. Six additional diagnostic runs reproduced the findings above. Identical saved views showed one current marker. Opening, searching, saving and triage made zero external requests. Only explicit Sync attempted Crossref and OpenAlex, both intercepted. I used disposable profiles and fixtures. Live services, native WebView and standalone RSS ingestion were outside this check.
