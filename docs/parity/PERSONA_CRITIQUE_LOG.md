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
