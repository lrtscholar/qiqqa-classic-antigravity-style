# Looseleaf Expedition independent review, round 1

**Hold for two majors. No blockers.** Reviewed the Expedition lane at `c28200b..bd6c177` against its ledger. Each category needs 9.5. The parity score covers the paper design and membership claims in this lane.

| Category | Score | Evidence |
| --- | ---: | --- |
| A · Correctness | 9.0 | The Expedition index and article reflect real membership. Reader ignores those memberships, and mixed-case exclusions fail. |
| B · Design and behavior | 9.2 | The index pad, taped article, slip, compact mode and responsive groups share the paper system. Reader still presents an inconsistent explanation of the same results. |
| C · Guardrails and security | 9.8 | Fewer raw and inline writes, no new dependency, local processing, escaped paper labels, clipboard helper and a reported desktop call. |
| D · Data safety and sync | 9.3 | The owner and request checks protect against late responses. A missed exclusion can still create an unwanted persistent tag. |
| E · UX and accessibility | 9.5 | The labeled count field, native controls, expanded states, focus return and numerical equivalents for the bars are sound in source. The editor wording needs to reflect the limits of term matching. |
| F · Code and tests | 9.4 | Good isolated coverage of mapping, invalid positions and interrupted requests. The display consumer and actual rules payload both need regression tests. |

## Findings

1. **Major. Reader shows the same themes on unrelated papers.** `apps/desktop/src/main_tab_reader.ts:58` supplies corrected catalog positions, but `src/qiqqa_reader_sidebar.ts:61–97` never consults them. The first slice always gets 36% and the first five labels appear for every paper. The nearby related list at lines 40 and 209–215 takes the first six other documents. A Node probe ran the production chart function on seven test rows. The first six each belonged to their own theme. The seventh had none. Rows one, six and seven produced identical charts. Replace both lists with actual memberships and shared-paper links from `expeditionLinks`, include a clear empty state, and test a paper beyond the first five and one with no membership.

2. **Major. Ignore can add the very tag the user excluded.** `apps/desktop/src/qiqqa_expedition.ts:44–60` trims but retains mixed-case exclusions. The actual Apply handler kept both copies of `ESG` in a Node probe. `src/main_actions.ts:641–643` passes that list unchanged. `crates/folio-app/src/engine_desktop_library.rs:716–730` builds a case-sensitive set, then writes the extracted tags. `crates/folio-review/src/lib.rs:34–70` looks up lowercase `esg`, so a title containing the acronym still generates the tag. Lowercase and deduplicate the ignored terms before dispatch. Explain how conflicting rules resolve. “Prefer matching terms” would reflect the five-tag limit more accurately than “Always include.” Note that the run adds tags and does not clear older ones. Test the submitted payload and a mixed-case acronym.

## Verification

Nine focused Node 22.24.0 tests passed across `qiqqa_expedition.test.ts` and `qiqqa_library_filters.test.ts`. Two additional isolated probes above used in-memory records and the pinned production snippets. Traced the catalog order, append-only full-text additions, filtered Library indices, Brainstorm handoff, library-owner invalidation, and Rust command parameters. No browser, native launch, network call, live library, build or typecheck in this pass. Integration owns those checks.
