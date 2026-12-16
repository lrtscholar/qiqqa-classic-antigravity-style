# Across disciplines · Independent review

16 December 2026. The reviewer worked read-only, separately from the implementation and source research. The discovery prompt supplies category B. Scores use the [project rubric](../../zotero/judges/JUDGE.md).

| Category | Round 1 | Round 2 |
| --- | ---: | ---: |
| A · Correctness | 9.3 | 9.7 |
| B · Discovery prompt coverage | 9.6 | 9.6 |
| C · Guardrails and security | 9.8 | 9.8 |
| D · Data safety | 9.6 | 9.7 |
| E · UX and accessibility | 9.4 | 9.7 |
| F · Code quality and tests | 9.6 | 9.7 |

## Findings and resolution

- **Major** · `apps/desktop/src/discovery_sources.ts:103–111` in round 1 discarded author, year and venue when a second provider supplied a more complete DOI match. The shared work merger now runs before building the byline. Tests check the saved reference.
- **Major** · `apps/desktop/src/styles/research_discovery.css:13–19` in round 1 permitted the title and saved count to overlap on the night persona. The header has an explicit grid gap. A subsequent overlap in a topic row on a wide desktop also received additional spacing.
- **Minor** · `apps/desktop/src/research_discovery.ts:332–333,406` in round 1 attributed some management follow-ups to the source discipline. They now use management field 14.
- **Minor** · `apps/desktop/src/discovery_core.ts:243–248` in round 1 treated the second member of a saved analogy as unseen. The trail and selection now share coverage logic.
- **Minor** · `apps/desktop/src/discovery_core.ts:220` in round 1 contained a stray character in a locator. It now reads “section 1”.

Round 2 passed with zero remaining blockers, majors or minors. The reviewer ran the six focused unit tests and separately checked the 20 analogy pairs, DOI metadata through saving, surprise selection, the revised locator, catalog correspondence and the structure of all 53 citation records. The reviewer read the 20 passing Playwright results from the parent run. They did not independently verify every remote publication.
