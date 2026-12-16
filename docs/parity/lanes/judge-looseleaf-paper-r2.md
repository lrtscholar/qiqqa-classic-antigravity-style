# Independent review of the Looseleaf paper shell and reference tools, round 2

**Pass on `dcd9994`.** Every category clears 9.5. Zero blockers, zero majors and one minor. I reviewed `c31bf90`, checked the mixed card repair in `87ecbe1`, and repeated the storage and contrast probes on `dcd9994`. Paths are relative to `apps/desktop/`.

| Category | Score | Evidence |
| --- | ---: | --- |
| A Correctness | 9.8 | Creating a claim, harvesting, linking and both delete actions wait for a verified save. |
| B Design and behavior parity | 9.8 | The guide, manual, ledger and settings share legible sheets, index pads, links and marked selections. |
| C Guardrails and security | 9.8 | Evidence stays literal. Storage helpers, registered keys and dependency boundaries remain in place. Only a revision hash goes into the writer receipt. |
| D Data safety and sync | 9.7 | Peer edits and Vault restores use the same revision lock. Failed writes and stale editors retained recoverable inputs. |
| E UX and accessibility | 9.5 | Dark paper and mixed cards meet contrast. A keyboard user can lose their place during a conflict refresh. |
| F Code quality and tests | 9.7 | Centralized commit logic, direct quota and relationship regressions, a two-window case and broad color coverage. |

## Finding

1. **Minor. Keyboard focus after a stale save.** `src/discourse_ledger.ts:198–206,353–355`. Focus Link evidence on a stale card and submit after a peer has saved another claim. When the claims can safely refresh, the handler restores focus to the old button and then replaces it. A DOM double modeling removal of the active element reported focus on the document body. Track the button to refocus separately from the claim whose draft should be cleared. After the refresh, focus the corresponding new button while keeping its pending fields.

## Findings resolved

1. **Storage refusal.** `src/discourse_ledger.ts:110–111,173–216,358–447`. A thrown quota error, a silently dropped write and denied IndexedDB access left the quote editable. Retrying produced exactly one passage. Failure and retry also worked for creating claims, harvesting and both delete actions. Uncommitted evidence stayed out of the Word outline.
2. **Relationship-only drafts.** `src/discourse_ledger.ts:227–240,345–355`. Choosing Contrasts on B before linking A survives the redraw. Submission retained Contrasts in storage and the Word outline. A separate unfinished quotation survived.
3. **Custom palettes.** `src/theme_appearance.ts:115–155,163–207`. With Paper set to `#111111`, index text now measures **6.31∶1** on the pad. A mixed card on desk `#009600` and paper `#fc005e` measured 4.49∶1 on `c31bf90` and **5.21∶1** after repair. Saved choices stayed intact.
4. **Two editors.** `src/discourse_ledger.ts:153–216`, `src/studio_vault_core.ts:262–263`. On `87ecbe1`, the second writer replaced a first writer’s saved quote. On `dcd9994`, the second writer saw the latest saved claim and retained its draft. Retrying kept both passages. Deleting a claim elsewhere left an unfinished draft available to copy instead of binding it to another claim.

## Verification

I ran 129 passing Node 22 tests including contrast, palette, Home, storage, Vault, guide, HTML and layer checks. Independent in-memory DOM, storage and IndexedDB doubles exercised the production event handlers and revision logic.

I evaluated 24 curated Looseleaf themes and 1,225 custom combinations. On the sampled solid and textured surfaces every tested text ink met 4.5∶1, including the four custom Studio inks. Control borders reached at least 3.06∶1 under the texture stress case. I did not run a browser, typecheck or build. The integration runner owns those checks.
