# Third-party licences outside the permissive allow-list

Folio Studio's own code is MIT OR Apache-2.0. The core Rust workspace and the shipped npm packages
use only permissive licences, and CI enforces this (`cargo deny check licenses` with
[`deny.toml`](deny.toml), and `npm run check:licenses` in `apps/desktop`).

The Tauri desktop shell (`apps/desktop/src-tauri`) is built outside that workspace. Tauri itself
depends on these crates, which are licensed under the Mozilla Public License 2.0:

| Crate | Licence | Pulled in by |
|---|---|---|
| cssparser | MPL-2.0 | selectors |
| cssparser-macros | MPL-2.0 | cssparser |
| selectors | MPL-2.0 | `dom_query`, used by `tauri-utils` |
| dtoa-short | MPL-2.0 | cssparser |
| option-ext | MPL-2.0 | `dirs-sys`, used by Tauri for config folders |

MPL-2.0 is a file-level licence: it applies to those crates' own source files, not to Folio Studio's
code. Folio Studio uses them unmodified; their source is available from crates.io at the versions
recorded in the desktop shell's lock file.
