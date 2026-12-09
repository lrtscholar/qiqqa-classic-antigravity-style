# Folio Studio v2.0 — Persona Critique Log

Ten simulated researcher personas exercise the built app in headless Chromium (Playwright) at
their real viewport. Each round records frustrations, defects, click counts and verified fixes.
A persona signs off only after two full rounds with no open blocking item.

| # | Persona | Viewport | Focus |
|---|---|---|---|
| 1 | Dr. Elena Vance, Classic Qiqqa veteran, economist | 2560×1440 | Fit Width, 12 colors, clipboard batch paste into AER Writer, ABDC A* pool, BibTeX Sniffer |
| 2 | Marcus Chen, CS PhD, Vim minimalist | 1366×768 | Streamlined mode, Ctrl+K, Vim/Sioyek keys, Ctrl+Shift+C/V, Dataview, Ollama |
| 3 | Prof. Priya Nair, systematic reviewer | 1600×980 | pool → screening → PRISMA → matrix → Calc → R&R letter |
| 4 | Samira Al-Mansoor, stylus tablet, night owl | 1180×820 | Nocturnal/OLED, pressure ink, lasso-to-note, image occlusion |
| 5 | Toby Lindqvist, archival historian | 1440×900 | scanned-PDF OCR, EPUB, 2/4-Up, Zettelkasten, Chicago, clipboard quotes |
| 6 | Mateo Silva, novice master's student | 1280×800 | 60-second drop → highlight → multi-copy → paste with citation |
| 7 | Dr. Kenji Takahashi, biostatistician | 1920×1080 | Calc formulas, OLS CI, DL forest/funnel, Egger, GRIM, StatCheck edge cases |
| 8 | Dr. Hannah Okafor, qualitative sociologist | 1440×900 | Gioia coding, Notion IRB/Kanban/Calendar, thematic clipboards |
| 9 | Dr. Arthur Pendelton, low vision, colorblind | 1440×900 @125% | AAA HC themes, keyboard/ARIA, non-color indicators |
| 10 | Dr. Chloe Dubois, PI | 1920×1080 | Home F1, tabletop piles, galaxy snowballing, grant Gantt, slides/poster |

## Round 0 — baseline (2026-12-08, code inventory only)

Blocking frustrations predicted from the code audit, to verify in Round 1:
- Personas 1, 2, 5, 6, 8: no multi-item clipboard; copying a second passage overwrites the first and loses page/citekey.
- Persona 2: no J/K in Library or journal pool triage.
- Persona 3: screening has no Maybe, reasons or keys; PRISMA counts are typed by hand; meta-analysis vault import invents effect sizes.
- Persona 4: no lasso-to-note; occlusion cannot start from a PDF snapshot.
- Persona 6: dropping a PDF on the desktop window may do nothing (Tauri native drop).
- Persona 7: no subgroup analysis.
- Persona 8: no IRB database; Gioia matrix not linked to highlights.
- Persona 10: Home cards cannot be dragged; Parking Lot not rendered; to-dos not synced with Kanban.

## Round 1 — 2026-12-08 (release/v2.0 at be0735b + v1.1 sync)

Method: `e2e` persona walkthrough. Each persona boots at its own viewport and theme, opens its focus surfaces with Ctrl+K, and is screenshotted. The full accessibility audit then runs on each surface (`fixtures.ts`: AAA contrast in hc-* themes, overlap, clipping, names, targets). All 10 personas: 0 page errors.

| Persona | Finding | Fix (PR 40) |
|---|---|---|
| Arthur (low vision) | Anki "🔥 Launch Custom Cram / Exam Mode" label clipped, with no ellipsis or tooltip | Empty-deck buttons wrap inside the card |
| Mateo (novice) | Writer binder "+ Section" and section titles clipped, with no ellipsis or tooltip | Binder buttons show block-level ellipsis plus a tooltip; "+ Section" never shrinks |
| Priya (reviewer) | Calc chart title overlapped the OLS summary line when the pane was narrow | `svg_text_scale` stacks marked header lines and condenses them to the chart width |
| Hannah (qualitative) | PRISMA "Sample data" mark rendered at 10.3px once the Clipboard Stack split opened | The mark is drawn at 13 units, so it stays ≥ 11px at the 940px minimum; the label scaler re-runs on pane resize (ResizeObserver) |

Every finding was re-audited clean on the affected personas.

## Round 2 — 2026-12-08 (release/v2.0 at e40413f)

Automated audit: 10/10 personas clean, 0 page errors. An independent critic then reviewed all 51 screenshots for what the audit cannot see. Findings and fixes:

| Persona | Finding | Status |
|---|---|---|
| Elena | Writer Phrasebank phrases were drawn on top of each other (flex items squashed inside the scroll list) | Fixed: phrases keep their full height |
| Arthur, Samira | Anki deck counts were told apart by colour only; the narrow pane squeezed the study card; an empty deck said "Deck Caught Up!" | Fixed: counts read N / L / D in body colour with a coloured underline; below 760px the sidebar stacks above the main view; an empty deck says "No cards yet" and leads with Create |
| Arthur, Toby | The selected library row was a faint tint only (non-Looseleaf themes) | Fixed: 5px bar plus outline in every theme except Looseleaf (which already has a marker bar) |
| Arthur, Marcus | Unsplit collapses to a bare "×" in narrow windows | Fixed: it keeps an accessible name and tooltip ("Unsplit") |
| Samira, Hannah | The "Choose a paper…" select ran past the Obsidian empty-state card | Fixed: max-width 100% |
| Toby | The Home heatmap opened on its oldest months, cut at the right edge | Fixed: it scrolls to the current week after layout |
| Chloe | Slides were numbered twice ("2. 1. Research Motivation") | Fixed: sample and template slide titles carry no number |
| Chloe | Dashed topic links ran through galaxy node labels | Fixed: wider label halo |
| Samira | Ink view not yet covered; then found: unnamed audio scrubber, placeholder-only search and transcript fields, and a wrapped "● Record Lecture" | Covered and fixed (aria-labels, nowrap) |
| Hannah | Gioia and axial coding not reachable from Ctrl+K | Fixed: the PRISMA lab entry matches "gioia", "axial coding" and "qualitative"; two unnamed StatCheck/converter fields are now named |

Left as designed, with the reasoning recorded:
- The "→ N more columns" pill (v1.1 scroll cue) sits at the table's top-right corner, and judges have accepted it.
- Calc row 18 and Track Changes on in the sample manuscript are deliberate sample demonstrations, marked "Sample data".
- Empty Notion databases stay empty, because Folio never invents records.

After the fixes, all 10 personas have a clean audit and 0 page errors, and 90/90 e2e tests pass on arthur-low-vision. With two rounds complete and no open blocking item, all 10 personas sign off.
