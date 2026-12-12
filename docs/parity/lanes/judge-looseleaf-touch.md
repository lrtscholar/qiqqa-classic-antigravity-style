# Independent touch sizing and regression review

| Category | /10 | Evidence |
| --- | ---: | --- |
| A Correctness | 9.7 | The short-screen filter and catalog have usable scroll space. Both table layouts use the same touch row height. |
| B Workflow parity | 9.6 | Collections, filters and batch selection work with the revised target sizes. Desktop table density is preserved. |
| C Guardrails and security | 9.8 | Screen-only rules use the existing setting. No dependency, network call, telemetry or HTML sink added. |
| D Data safety and sync | 9.8 | Row position stays in transient filter state. The patch creates no storage key and changes no record or sync operation. |
| E UX and accessibility | 9.6 | Touch controls, side tabs and selection labels have room to operate. Two bottom docks no longer collapse the filter. |
| F Code quality and tests | 9.7 | Direct filter, nested collection and short-screen interaction tests. Largest changed TypeScript file is 968 lines. |

**Pass for the touch and Library regression changes against `55338be09f46a1b33cb1e4d3e54d5ed4084497c8`.** No remaining blockers, majors or minors in scope. I included the new `src/styles/touch_mode.css`, the shared table sizing and the related tests. Theme transitions and Focus Room are outside this review.

## Findings

1. **Major, resolved — Bottom docking could hide the filter and leave only a table header.** `src/adaptive_sidebar_stage.ts:294–321` limits each dock to 130px in the tested two-dock layout. At 1024×576 the initial capture `dock149a-filter.png` shows no filter field. The integration measurement went from zero to 107px in the explorer. `src/styles/touch_mode.css:64–84` puts the two sections side by side and scrolls their parent. `dock149c-filter.png` shows the whole field. The intermediate table capture `dock149c-both.png` still showed headings alone. Lines 54–59 now reserve 112px for the list and let banners scroll away. `e2e/guardrails.spec.ts:169–197` checks the narrower viewport, both docks, filter focus and an actual checkbox click below the sticky header.

2. **Minor, resolved — Batch selection and side rail.** The label from `src/qiqqa_library_layout.ts:322` and `src/library_table_view.ts:153` inherited a 24px width. `src/styles/touch_mode.css:44–59` now gives it a 44px square inside a 56px checkbox column. The 45px side rail retains 44px inside its border. The test measures client width after resizing.

3. **Minor, resolved — Collection expander coverage.** The flat sample library has no nested collection. `e2e/guardrails.spec.ts:199–213` now creates, selects and expands a real branch. It requires a 44px control and clicks it to hide the child. `src/library_tree_ui.ts:155–160,199–201,319–332,535,549–563` supplies those creation, selection and expansion paths. `src/styles/touch_mode.css:9–11` sizes the row and chevron.

## Independent checks

`src/main_tab_library.ts:82–85`, `src/library_table_view.ts:70–79,123–130`, `src/qiqqa_library_layout.ts:274–275` and `src/zotero_layout_ui.ts:250–252` carry touch sizing through both layouts. Six Node 22 render checks over 1,000 entries verified 240 rendered rows, selection at index 504, exact spacer sums and heights of 46px for touch and 24/28/40px for desktop. I also exercised the extracted scroll handler at `src/qiqqa_library.ts:871–891` with simulated elements. Fractional positions 504.5 and 508.25 survived density changes, and a detached callback could not overwrite them. `tests/unit/library_parity_core.test.ts:244–255` adds a 100,000-entry window check.

I reviewed the touch stylesheet and its import, both focused specifications, the accessibility fixture, and their UI paths against `55338be`. The earlier `int148pw.log` records 20/20 focused cases across ten personas. That run predates the new docking and collection assertions. Integration subsequently reported six passing checks across the veteran and low-vision personas, including filter focus and checkbox activation with both bottom docks. The wider run including the new collection test was still in progress at review time. Four Library captures at widths of 1024–1536px and the Reader, Home, Research Studio and Configuration captures show a 45px status bar. Those captures predate collection sizing. I ran no browser, native build or bulk suite. This review covers the Windows development preview only. Paths start at `apps/desktop/`.

**Setting and audit.** `src/boot.ts:46–50` imports the touch sheet after theme styles. `src/qiqqa_configuration.ts:490–492`, `src/main_tab_config.ts:36–44` and `src/main_app_render.ts:92–95` carry the setting into the next render. `e2e/guardrails.spec.ts:138–149` uses the real control and checks it again after navigation. `e2e/fixtures.ts:275–278,359–361` allows 46px only in touch mode, keeping the 36px desktop ceiling and existing clipping checks.

**Drag verification.** `e2e/library_v2.spec.ts:6–25,113–149` imports one untagged Primer and distinct comparison papers. The initial stage is Unread at `src/library_import.ts:158–172`. `src/qiqqa_library_parity.ts:47–75` applies the tag and stage to the dragged records. The test selects each real filter and verifies both inclusion and exclusion. This checks the resulting membership even when a sync notification replaces the toast. It does not establish persistence after a restart.
