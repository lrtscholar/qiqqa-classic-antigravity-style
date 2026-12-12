# Looseleaf tablet controls and theme switching

## How to check the changes

1. Open Configuration with Shift+F1 and choose **Touchscreen & Stylus Tablet Mode**. Open Research Library. Use a finger or pen on the tabs, a collection arrow and a paper's checkbox. Scroll the smart views and lower filters to reach the rest of the controls.
2. Dock both side panels along the bottom of a short window. Scroll to the filter and focus it. Change View to a compact table. Scroll the sample notice out of the way to get to the rows below the column headings. Toggle a paper, create a nested collection and collapse its parent.
3. Turn tablet mode off. Check the density of the same table. Change the paper in Theme Gallery. The label and fill on primary controls should change together.
4. Play a local track in Focus room. Close with Escape and pause the same track on Home.

## Changes and independent review

- `2f233f6` loads `styles/touch_mode.css` after the theme rules in `boot.ts`. Table buttons and checkboxes have 44px targets. `main_tab_library.ts`, `qiqqa_library.ts`, `qiqqa_library_layout.ts`, `qiqqa_library_filters.ts`, `library_table_view.ts` and `zotero_layout_ui.ts` share the tablet row size for rendering, spacer height and scroll position. Desktop densities remain 24, 28 and 40px. The [Library review](judge-looseleaf-touch.md) scored 9.6–9.8.
- At 1024 × 576 both bottom docks previously left zero height for the explorer. In the revised layout I measured 107px inside its scroll area. The test scrolls the two docks, focuses the term filter, checks a real table row and uses a nested collection. `e2e/fixtures.ts` allows one 44px status row and its borders only in tablet mode. `e2e/guardrails.spec.ts` uses the actual preference. `e2e/library_v2.spec.ts` verifies membership after tag and stage drops even if a sync message replaces the notification.
- `5669ea8` pairs ink and fill changes on primary and Unsplit controls. After the [first review](judge-looseleaf-theme-transition.md) the night profiles exposed the same problem on other tabs. `236e019` extends the change to text controls in `styles/qiqqa_classic.css`, `styles/studio.css`, `styles/theme_skins.css` and the styles for Knowledge, Office, the CPU lab and the 3D Shelf. The Gallery checks both the light and dark choices without a delay. The [follow-up review](judge-looseleaf-theme-transition-r2.md) scored 9.7–10.
- `b699d15` verifies dialog removal and addresses the Home player directly in `e2e/focus_room.spec.ts`. The [playback test review](judge-focus-cleanup.md) scored 9.9–10.

## Verification

The desktop typecheck and production build passed. All 1,549 unit tests passed, including the new virtual row test in `tests/unit/library_parity_core.test.ts`. I verified the combined four-shard test listing contains each of 7,180 Playwright cases exactly once across ten personas. See the [pull request](https://github.com/lrtscholar/qiqqa-classic-antigravity-style/pull/55) for execution results. The browser uses simulated inputs. A physical pen and palm rejection still need hands-on testing.
