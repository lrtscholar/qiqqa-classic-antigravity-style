# Looseleaf paper across Knowledge and Office

## Coverage

| Area | Status | Work |
| --- | --- | --- |
| Knowledge | Implemented | Unified paper header and capture strip. Native buttons and pressed states for vault notes, databases and decks. Note views, database views and study navigation use Folio’s existing line icons. |
| Workspaces | Implemented | Ruled note drafting, flat previews, pad and slips, index cards, study feedback, board and Brainstorm surfaces. The selected paper ruling and density control texture. |
| Office | Implemented | Writer, Calc, Impress and PRISMA share toolbar and card treatments. The Office sheet now uses the desktop CSP-compatible stylesheet helper. Publication templates, non-paper slides, chart colors and data fills retain their own styles. |
| Quick Word and spreadsheet | Implemented | Studio-aware manuscript stock, outline cards, reference panel and table chrome. |
| Accessibility | Implemented | Suite switches restore focus after a redraw. The toolbar and side buttons have accessible names, selected states and visible keyboard focus. Additional baseline spacing keeps wrapped exclusion reasons clear in PRISMA. |

## Files

- `apps/desktop/src/styles/looseleaf_suites.css` uses the shared paper tokens within `[data-ll-style="1"]`. Import it after the shared paper and Studio CSS in the integration branch.
- `knowledge_productivity_suites.ts`, `knowledge_styles.ts`, `knowledge_obsidian*.ts` view files, `knowledge_notion_frame.ts`, `knowledge_anki.ts`, `qiqqa_brainstorm.ts`, `academic_office_and_stats_lab.ts`, `office_styles.ts` and `office_prisma_svg.ts`.
- Two fewer raw HTML assignments and two fewer inline style attributes, reflected in the existing unit baselines.
- New tests cover keyboard switching and theme isolation in `e2e/looseleaf_suites.spec.ts`, CSP in `e2e/csp.spec.ts`, and wrapped reasons in `tests/unit/prisma_svg.test.ts`.

## Verification

- 54 targeted Node 22 tests passed across HTML safety, inline styles, Vite layers, PRISMA SVG, Anki rendering, Markdown and Office parity.
- PostCSS parsed all 118 rules under the Looseleaf scope.
- The pre-change Chrome audit at 1440 × 900 found the PRISMA exclusion overlap. Integrated visual checks and full desktop-policy testing are pending. An initial Vite dev browser timed out before the shell became visible.
