# Independent Notes Link recheck for the Windows development preview

| Category | /10 | Evidence |
| --- | ---: | --- |
| A Correctness | 9.8 | All nine combinations of the original TeX and title cases preserved the source and opened the intended note. |
| B Workflow parity | 9.7 | Incoming and outgoing suggestions agree. Preview and graph resolve the same note ID. |
| C Guardrails and security | 9.8 | ID fallback checks identity. Changes stay local to Notes, with no new dependency, endpoint or permission. |
| D Data safety and sync | 9.8 | Protected keys, line breaks and surrounding text survived editing and an in-memory JSON round trip. |
| E UX and accessibility | 9.7 | The reported labels no longer produce placeholder text or false Create actions. Ordinary ampersands remain eligible. |
| F Code quality and tests | 9.7 | A shared mask governs matching and editing. Tests assert exact text and graph destinations. The changed source has 186 lines. |

**Pass at `14b415b568a1f6517d4b34eedc4908145667298c` against `c31a4e7`.** Both previous minor findings are resolved. No remaining findings in this targeted review. No release decision. Paths start at `apps/desktop/src/`.

## Corrected findings

1. **Minor, resolved — TeX brace clusters.** `knowledge_mentions.ts:23–51,88–98,113–126,168–185` preserves line endings and character offsets while excluding brace groups from suggestions and edits. With Alpha as an alias and paper key, `\citep*{Alpha, Beta}`, `\citep {Alpha, Beta}` and `\footcite{Alpha,Beta}` yielded no suggestions in either direction. Direct attempts to link the key returned false. Adding “Alpha matters” linked only that later occurrence. `../tests/unit/research_note_sources.test.ts:147–165` checks these forms alongside standard citations, math and block references.

2. **Minor, resolved — Markdown in titles and labels.** `knowledge_mentions.ts:58–73` uses a verified note ID for a title containing syntax that the Markdown renderer processes before wiki links. With alias `research design`, all three titles `Measuring $R^2$ in trials`, `A &amp; B` and `A ((Table1)) reference` produced `[[chosen|research design]]`. Preview opened the existing note and the graph had a single wiki edge to `note:chosen`. Used as labels, the same strings produced no unsafe suggestion or visible placeholder. A plain `Research & Design` control worked as both title and label. `../tests/unit/research_note_sources.test.ts:167–190` exercises title fallback, rendering and graph identity.

I ran focused Node 22 checks against the actual matching, editing, rendering and graph functions. Each of the three citation examples was also paired with each of the three titles. All nine combined cases retained a Unicode prefix, CRLF breaks, inline math and a block reference, with no duplicate suggestion after serialization. I did not run a browser, build or full suite. The report covers newly generated links. The patch does not rewrite existing notes.
