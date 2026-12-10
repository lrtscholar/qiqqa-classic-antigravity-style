# Re-running the official-style CSL probe

The judge's round-4 probe renders 23 items in 22 citation clusters with ten official CSL styles
and compares the output with what Zotero (citeproc-js) writes. The official styles are CC BY-SA,
so they are not in the repository: the script downloads them into a temporary folder each time.
The regression tests in `crates/folio-citations/src/csl_engine_tests_probe.rs` cover the same
cases with styles written for the tests.

## What is in `docs/zotero/csl_probe/`

| File | What it is |
|---|---|
| `items.json` | 23 CSL-JSON items: a corporate author with two reports in one year, 21 authors, two undated web pages by one author, one author with three papers in a year and one earlier, a second author with the same surname and year, particles (`van der Berg`, a structured `de Gaulle`), a French title, rich text and `nocase`, a title in capitals, an em dash, `?` before a subtitle, an edited book, a chapter with two editors, a newspaper article, a thesis, an in-press item, DOI and URL. URLs point to `example.org`; the one DOI that is not real uses the `10.5555` test prefix. |
| `clusters.json` | 22 clusters, including `[s4, s1, s2, s3]`, `[as, s1]`, `[who1, who2]`, `[nd1, nd2]` and one with a locator. |
| `probe_main.rs` | A small program that renders the items with one style through `folio_citations::render_csl_items` and prints `CITE …` and `BIB …` lines. |
| `run.sh` | Downloads the ten styles, builds the program against this checkout and writes one text file per style. |

## Running it

```sh
docs/zotero/csl_probe/run.sh /tmp/csl-probe-out
```

It needs `cargo` and `curl` with access to `raw.githubusercontent.com`. Without an argument the
output goes to a new temporary folder; the script prints where. The build happens in a temporary
folder too, so nothing is written into the repository.

The styles are APA 7, Chicago 18 author-date and notes, MLA 9, IEEE, AMA 11, NLM
citation-sequence, Elsevier Harvard, the Academy of Management Review and APSA, as published in
the `master` branch of `citation-style-language/styles`.

## Comparing with Zotero

1. Import `items.json` into Zotero (File › Import, CSL JSON).
2. For each style, select the items of a cluster and use Create Bibliography from Items, or add
   the cluster as one citation in a document with the word-processor plugin.
3. Compare line by line with the `CITE` and `BIB` lines. The citations come in the order of
   `clusters.json`; the bibliography in the style's order.

## What to look for

- Two people with one surname and year: `(A. Smith, 2020; J. Smith, 2020)` in APA, initials in
  the bibliography, and no year suffix for Adam Smith.
- Year collapse: `(J. Smith, 2018, 2020a, 2020b, 2020c)`, with a comma between years.
- Undated works by one author: `(Brown, n.d.-a, n.d.-b)`; the suffix never lands on the accessed
  date.
- Year suffixes in bibliography order: `Global tuberculosis report` is `2015a` in APA.
- Edited books in Chicago: `Clegg, Stewart R., Cynthia Hardy, and Walter R. Nord, eds.`
- Particles: `van der Berg, A.` in APA, AMA and NLM, `(Sartre, van der Berg, & de Gaulle, 2005)`
  in AMR.
- French title spacing kept: `La distinction : critique sociale du jugement`.
- No doubled spaces (`[Online]. Available:` in IEEE).
