# Research Studio integration review, round 1

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 9.2 |
| B Workflow parity and lane promises | 9.3 |
| C Guardrails and security | 9.8 |
| D Data safety and sync | 9.4 |
| E Usability and accessibility | 9.5 |
| F Code quality and tests | 9.6 |

**Hold at `27f2509` against `51ef470`. Zero blockers, one major and two minors.** A researcher's quoted text must survive the entire transfer, including a deliberate InCite reformat. Paths below start at `apps/desktop/src`.

1. **Major. A literal brace expression within source material becomes a citation to a different article.** I saved a Clipboard clip from A reading `literal {example}` and inserted it into Writing. A has key `source` and B has key `example`. The saved project correctly contained only A's binding. I used the real Writer append and reload, copied the blocks into Quick Word and ran the InCite reformat functions. The manuscript changed from `Clipboard clip · literal {example} [@source] (p. 2)` to `Clipboard clip · literal [1] [@example] [@source] (p. 2)`. The plan listed B ahead of A with no warning. An unmatched expression like `{stats}` instead blocks reformatting. The original project survives.

   `research_writing_core.ts:253–268,282–285` escapes other syntax but leaves these braces live. `research_writing.ts:514–525,657–660` inserts the generated material with empty captured ranges. `word_citation_plan.ts:126–131` and `main_tab_incite_expedition.ts:76–85` then accept the placeholder. The same issue occurs in appended plans, reading notes, box excerpts and highlight comments. Captured text taken through a Markdown recovery download also loses this protection at `writing_ranges.ts:277–279`. Preserve the literal span or escape both braces in generated content and the captured branch of portable Markdown. Test the full transfer including reformat, keeping hand-authored placeholders operative.

2. **Minor. A repeated at-sign can hide the generated reference.** A clip ending in `x@@example` yielded `x@\@example [@source] (p. 2)`. Studio and Quick Word both reported zero references and no issues. `research_writing_core.ts:255` escapes only the second sign. `writing_citations.ts:57,80–103,136–138` protects the whole resulting command and its bracketed argument. Escape the start of a repeated run in copied text as well. Preserve ordinary email addresses.

3. **Minor. The Brief and Guide omit the library identity check applied in Writing.** I supplied a `parseResearchData`-accepted project in library A with a binding owned by library B at the same document ID and key. Writing flagged “Source changed”. Brief exported the local article and listed no issue. This was an inconsistent stored record. I did not establish a normal edit path that creates it. Pass the active library ID from `research_brief.ts:273,467` and `research_guide.ts:43` through `research_brief_core.ts:31–36` to `writingCatalog`. An empty library ID disables the ownership check in `writing_bindings.ts:56–58`.

## Verification

- All 337 tests in 25 targeted Node 22 files passed serially. I traced the earlier Guide, Papers, Practice, Writing, Quick Word, Brief, Clipboard and Journal Radar fixes. The focused diff check passed. No reviewed TS module reached 1,000 lines.
- A separate 414-case source transfer sweep found eight brace substitutions and eight suppressed references. Those failures disappeared when the generated text was escaped in memory. This is a proposed repair check, not a passing retest of committed code.
- Fourteen independent assertions passed across Brief delivery guards, native annotation identity, changed passages and project removal. I used disposable in-memory stores and synthetic inputs. A collision batch of 133 OpenAlex-shaped records produced 133 distinct keys and no unearned journal ranks. The scoped journal lookup selected the intended ISSN.
- I reviewed the integration paths above against the lane promises and shared rubric. This pass did not run a browser, native desktop, live provider, system clipboard, real DOCX application, full CI matrix or independent visual review. No P3 plugin functionality was assumed.
