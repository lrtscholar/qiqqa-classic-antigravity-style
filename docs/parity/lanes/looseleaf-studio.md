# Looseleaf in Research Studio

## Scope

Implemented in `apps/desktop/src/styles/looseleaf_studio.css` on top of the shared paper and shell styles in `5c0158a`. The integration branch imports this file after `looseleaf_shell.css`.

- Overview, Papers, Atlas, Evidence, Ideas, Writing, Practice, Brief and Project guide use the shell's paper, grain, ink, action marker, highlighted choices and warm shadows. Top tabs sit on a shared strip. At Studio's existing wide breakpoint the optional left navigation is a ruled pad.
- The project title has a highlighter stroke. Pinned paper details appear only on the main sheet. Compact mode omits the tape and binder. Diagrams use the chosen paper ruling inside the graphics to keep marks off chart labels, typed manuscripts and dense tables.
- Classic Home and Studio share timer controls. The Focus room retains its scenery, scene colors and clock while its labels and controls follow the chosen typeface and corners.
- The Studio typography and common controls also apply to Quick Word's `.rs-scope` surfaces. The five Studio color choices remain available. Deep ocean keeps its dark fields and label ink even on light paper. No data, logic, external assets, runtime styles, shortcuts or dependencies changed here.

## Verification

- esbuild parsed and minified the final stylesheet without warnings. `git diff --cached --check` was clean.
- A contrast sweep using `looseleafColors(harmonizePaletteContrast(palette))` from `5c0158a` checked 2,352 pairs across the 24 built-in Looseleaf palettes. It covered the primary marker and selection, plus ink, muted text, links and four accent choices on the pad, paper, slip, photo, card and 9% accent tint. Minimums were 4.60 for the marker and 5.34 for the accents. Deep ocean has an independent palette and was checked separately in Chrome.
- With the original production snapshot `b6aeebf`, `5b45d00` paper foundation and the initial draft of this stylesheet injected in a disposable, offline Chrome test context, all eight sections and Project guide passed the existing fixture audit at 1310×825. A second audit without grain checked contrast on the solid backing colors.
- The 640×891 compact, large text, Deep ocean pass covered those nine views and Focus room. Only the second, texture-free audit of the guide title reported a contrast failure. The title had a mixed color that the old audit could not parse. The final Ocean pad uses its solid surface token. A dark Mulberry sidebar pass on `ll-night-library` also identified an issue with the older shared marker fallback, addressed by the newer ink logic in `5c0158a`.
- Pending integration verification covers the final compiled shell and stylesheet together, the fixed dark and Ocean states, saved projects with data, full persona checks and native WebView. A local Vite attempt did not reach the shell within the fixture's five-second startup timeout. The integration owner is running the browser checks serially to limit memory use.
