# Vendored hayagriva 0.10.1

This folder is a modified copy of [hayagriva](https://github.com/typst/hayagriva) 0.10.1, taken
from the crates.io release. hayagriva is licensed under MIT OR Apache-2.0
(`LICENSE-MIT`, `LICENSE-APACHE`); the modified copy keeps both licences.

Folio Studio uses it for CSL rendering in `crates/folio-citations`. The package is renamed to
`folio-hayagriva` (the library is still called `hayagriva`) and is wired in through the workspace
dependency `hayagriva = { package = "folio-hayagriva", path = "vendor/hayagriva", … }`. It is not a
`[patch.crates-io]`, because Typst (used by `folio-publish`) needs the crates.io release with its
style archive. The crate is excluded from the workspace, so `cargo test --workspace` does not run
upstream's tests (some need CC BY-SA test data that is not included here).

## Removed from the release

- `archive/` (CBOR style and locale archive), `styles/`, `tests/` except `tests/data/basic.yml`
  and `tests/data/lotr.bib`, `docs/`, `src/main.rs` (CLI), `src/csl/archive.rs`, and the
  `archive` and `cli` features with their optional dependencies (`ciborium`, `clap`, `strum`)
  and dev-dependencies (`heck`, `regex`). The CSL styles and locales are CC BY-SA and are not
  shipped by Folio Studio.
- The unit tests that read those files (`test_csl`, and four tests behind the `archive`
  feature); the crate-level usage example is marked `ignore`.
- `NOTICE` now says that the CC BY-SA files are not included.

## Changes to the engine

All in `src/csl/`. Each change carries a "Vendored change (Folio)" comment in the code.

1. **Cumulative disambiguation** (`mod.rs`, `taxonomy.rs`, `rendering/names.rs`). The
   `DisambiguateState` enum became a struct (`names`, `choose`, `year_suffix`), so expanded
   names stay when a year suffix is added later, as CSL 1.0.2 asks.
2. **Name disambiguation stays out of the bibliography** (`mod.rs`,
   `SpeculativeCiteProperties::for_bibliography`). Upstream copied the citation's name forms into
   the bibliography, so two Smiths came out as `Smith. (2020).`.
3. **Global given-name disambiguation** (`mod.rs`, `disambiguate_given_names_globally`). For
   every `givenname-disambiguation-rule` except `by-cite`, a rendered name that reads like the
   name of another person gets initials, then the full given name (unless the rule is limited
   to initials), in every cite. The `primary-name` rules compare first names only, so APA keeps
   `Oblinger & Oblinger`. `J. J. Doe` and `J.J. Doe` count as one person. Upstream had no such
   step, so `(Smith, 2020; Smith, 2020)` stayed ambiguous and a year suffix went to a different
   person.
4. **Disambiguation per ambiguous set** (`mod.rs`, `finish`). A method counts only when it
   changes how an item renders, and the next method is tried per set. Upstream stopped all sets
   as soon as any set "changed" (even without a visible change), so after three rounds whole
   documents had no year suffixes (`(World Health Organization, 2015; 2015)`).
5. **`disambiguate="true"` for every item of the set** (`disambiguate_with_choose`). Upstream
   skipped the first item, so MLA wrote `(Smith; Smith, "Second")`.
6. **Year suffixes in bibliography order** (`disambiguate_year_suffix`, `sort.rs`). Suffixes
   follow the bibliography sort, not the order of first citation; ties in the citation sort keep
   the bibliography order, so `2015a, 2015b` stay in order.
7. **Undated items get year suffixes** (`disambiguate_year_suffix`). Two items without an issued
   date by one author now get `n.d.-a`, `n.d.-b`.
8. **The implicit year suffix** goes on the issued year, or after the `no date` term when there
   is no issued date (`rendering/mod.rs`). Upstream put it on the first date of any kind
   (`accessed May 1, 2024a`).
9. **Cite grouping** (`mod.rs`, step 3, `cite_group_delimiter`). Cites with the same rendered
   names are moved next to the first of them; grouping is on when the style sets
   `cite-group-delimiter` or collapses by year, and the delimiter defaults to `", "` (CSL 1.0.2).
   The group delimiter goes between members of one group only. Upstream used the layout
   delimiter (`(Smith, 2018; 2020a)`), wrote the group delimiter between groups after a
   one-cite group, mixed up group numbers, and grouped citation-number styles too.
10. **Collapsing** (`collapse_items`, `do_citation`). A later cite of a group drops its names
    only, so `n.d.` and locators stay (upstream kept only the first date, which gave
    `(Brown, n.d.; )`). With `year-suffix` collapsing, only a cite with the same year as the one
    before shows just its suffix; after a run of suffixes the after-collapse delimiter follows.
    `year-suffix-delimiter` defaults to an explicit `cite-group-delimiter`, else the layout
    delimiter, as in citeproc-js.
11. **Empty cites are left out with their delimiter** when a citation is assembled.
12. **Substitutes inside `cs:choose` and `cs:group`** (`rendering/names.rs`,
    `inherit_substitute`). A `cs:names` there inherits the options, `cs:name`, `cs:et-al` and
    `cs:label` of the substituted `cs:names`, as a direct child does (Chicago's editors with
    `eds.`).
13. **CSL-JSON family names are kept whole** (`taxonomy.rs`). Upstream parsed a family name
    without particle fields like free text, so `van der Berg` became the dropping particle
    `van der` and the family `Berg` (`Berg, A. van der` in APA). Kept whole, `van der` is the
    non-dropping particle, as in citeproc-js.
14. `#![allow(clippy::all)]` in `lib.rs`: the upstream code is kept as published, and newer
    clippy versions flag a few of its lines.

15. **Year-suffix ranges and locators** (`mod.rs`, `collapse_year_suffix_ranges`). Runs of at
    least three consecutive suffixes in one cite group use an en dash. A gap, another year
    or a locator ends the run. A cite with a locator keeps its year and the next cite starts
    with the full year. Undated items keep their rendered date terms. The Folio regression
    uses a minimal author-date style. The Annual Reviews Author-Date style was verified with
    the official XML in a temporary folder.

16. **Compare effective cite text** (`mod.rs`, `finish_with_cite_comparison`). Folio supplies
    the comparison text after applying its title-case rules for the cited item's language.
    Cite grouping compares plain names and substitutes. Folio checks ambiguity using the
    rendered text and its visible formatting after decoding rich text. A `nocase` span
    protects the case of its text and contributes no formatting to the comparison.
    Sorting and the returned render tree keep their existing behavior, and `finish`
    still provides the default comparison.

## Checked against the CSL test suite

With upstream's `tests/citeproc.rs` harness and the CSL processor test suite (run outside the
repository), 528 of 841 tests pass, against 511 for the release. 19 more pass:
`bugreports_CollapseFailure`, `bugreports_DisambiguationAddNames`, `bugreports_SortSecondaryKey`,
`bugreports_disambigHang`, `collapse_AuthorCollapseNoDateSorted`,
`disambiguate_AllNamesGenerally`, `disambiguate_AllNamesSimpleSequence`,
`disambiguate_DisambiguateTrueReflectedInBibliography`, `disambiguate_ExtraTextCitation`,
`disambiguate_PrimaryNameGenerally`, `disambiguate_PrimaryNameWithInitialsLimitedToPrimary`,
`disambiguate_PrimaryNameWithParticle`, `disambiguate_YearSuffixAndSort`,
`magic_CapitalizeFirstOccurringNameParticle`, `name_ParseNames`, `name_ParticleCaps1`,
`name_ParticleCaps2`, `name_ParticleParse1`, `sort_ChicagoYearSuffix2`.

Two that passed no longer do: `disambiguate_YearCollapseWithInstitution` and
`disambiguate_YearSuffixWithEtAlSubsequent` expect `(Smith 2000a; 2000b; 2000c)` for
`collapse="year"` without a `cite-group-delimiter`. CSL 1.0.2 sets that default to `", "`, as
`bugreports_CollapseFailure` in the same suite expects, and APA 7 writes `(Smith, 2000a, 2000b)`,
so the default follows the specification.

The upstream unit tests that remain (52) pass.
