# Looseleaf Notes graph

## Scope

The Notes relation graph in the [plugin research](../../zotero/research_plugins.md) now has a map and a searchable list. This addresses navigation between notes and papers. The Library's two-way related-item editor in Z2 and citation discovery are separate features. The graph reads the existing [source model](research-note-sources.md) without changing source identities, stored notes or synchronization.

## Interaction

- Choose Whole vault, Direct links or Within two links. The active note is marked by name and a double circle. Unlinked notes only uses the whole vault, ignores tags and counts paper links only when Papers is on. The existing model shows up to 24 papers and the first five tags per note.
- Hover or focus a symbol to trace its neighbors. Arrow keys, Home and End move focus. Click, Enter or Space opens a note or paper, or filters the sidebar by tag. Link list includes full titles and both ends of each link. Hollow symbols have no links in the current view.
- Drag or use Shift with an arrow key to pin a position. Reset all pins clears the stored layout. A canceled drag leaves the saved position alone. Edges follow the moving point. The diagram measures captions at the selected type size and leaves crowded names to the readout and list. Existing pins can coincide.
- The map, list, symbol layout and pointer transforms live in `apps/desktop/src/knowledge_graph_view.ts`. The center and wiring modules call the same model, paper resolver and vault writer as the rest of Notes. `styles/looseleaf_note_graph.css` uses the existing theme inks and paper textures. The only shared registrations are the CSS import in `boot.ts` and the Knowledge layer in `vite.config.ts`.

## Follow-up

The link filter searches endpoint names only and survives an empty graph. Only the current note carries the current marker. Filter and pin writes share the same pending redraw, so rapid pinning cannot leave a stale graph on screen.

## Checks

The focused Node cases in `looseleaf_note_graph.test.ts` cover escaped titles, repeated links, ownership, duplicate IDs, scope, empty results, collision handling and position round trips. The existing source and model tests, layer and inline style checks passed. The changed source modules passed strict TypeScript checking. No HTML or inline style baseline changed.

For integration, run `e2e/looseleaf_note_graph.spec.ts` with Mateo and Samira after the production build. Check the current paper in Reader, narrow widths, large text, the selected graph filter after redraw, keyboard focus, resizing after a drag, and a single write on note navigation. Browser, native and full-suite results are outside this focused lane.
