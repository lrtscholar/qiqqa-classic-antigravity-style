# Theme Gallery

Folio Studio ships Looseleaf (the default), the 23 other Looseleaf combinations and 16 Classic Qiqqa / Studio
themes, plus the **Theme Gallery**: 218 more whole-app themes in 13 families. Pick one from the Themes drawer
(status bar → Themes), from Configuration (Shift+F1 → Appearance), or by typing its name in the command finder
(Ctrl+K). The picker groups themes by family, previews each one, and can be searched by name, style or source
and filtered to light or dark.

## How a gallery theme works

Each gallery theme is two parts, both original to this repository:

1. **A palette** (`src/theme_gallery.ts`): five colours (desk, paper, pad, ink, accent) plus optional fill,
   title-bar colour, pane pattern and font stack. Fonts are system font stacks only; nothing new is bundled.
2. **A component skin** (`src/styles/theme_skins.css`): one of 24 shape languages (stationery, sketch, sticker,
   editorial, academic, swiss, modern, flat, soft, capsule, brutal, riso, clay, neumorph, papercut, glass,
   gloss, metal, bevel, luna, onebit, terminal, pixel, scifi). A skin changes radii, strokes, shadows, stripes,
   patterns and type, never border widths or padding, so no layout reflows between themes.

Every fill a skin paints behind text comes from a `--sk-*` token computed in `src/theme_skin.ts`, which nudges
the fill until the palette's text, muted text and links reach WCAG AA (4.5:1) on it, and picks the primary-button
label colour that reads best on the accent fill. `tests/unit/theme_gallery.test.ts` checks all 218 palettes and
every skin fill; `e2e/suites.spec.ts` audits Home and Library for one theme per skin, light and dark.

## Sources, licenses and what was used

No code, CSS, fonts, icons or images were copied from any project below, and all skin CSS was written from
scratch. Most palettes were picked by eye from these references. Some reuse published colour values, adjusted
where needed to pass the contrast checks: the **Multi-Theme Kit Palettes** (adapted from daisyUI's themes),
**Vampire Night** (adapted from the Dracula colour scheme), **Tufte Handout** and **Tufte Handout Dark** (adapted
from Tufte CSS), **Retro Arcade** (adapted from the Solarized palette) and the themes credited to tweakcn in
`src/theme_gallery.ts` (adapted from tweakcn presets). Their notices are reproduced below. Theme names are generic: themes
that recall a vendor's desktop or a game console carry descriptive names, not trademarks.

| Family | Visual references | License as published |
| --- | --- | --- |
| Stationery Papers | Ephemera (Cream, Kraft, Ledger, Blueprint, Newsprint, Carbon); Dossier UI; Papernote UI; Bloc for Obsidian; Paper Shaders (fibre technique); jawnpaper and The Paper Style Field Guide | MIT; MIT; MIT; MIT; Apache-2.0; jawnpaper and the Field Guide: **license unverified, visual reference only** |
| Hand-Drawn & Sketch | PaperCSS; DoodleCSS; wired-elements; Bootswatch Sketchy; Sketchcn; blackchalk; handdrawn.css; PlopUI; Hugo Notebook; Zine Portfolio (defuss-shadcn); Gelpen | ISC; MIT; MIT; MIT; MIT; MIT; CC0-1.0; MIT; MIT; MIT; Gelpen is a Framer template: **visual reference only** |
| Editorial & Academic Print | Tufte CSS; LaTeX.css; Masthead (free edition); Water.css; MVP.css; Sakura; new.css; Pico CSS; Simple.css | all MIT (Pico and Simple.css are archived) |
| Design Gallery (web and mobile) | design-md gallery: Paper, Swiss, Ledger, Mono, Atelier, Noir, Harbor, Nordic, Clinic, Terra, Chalk, Pop, Tideline, Vantage, Kiln, Morrow, Fieldstone, Stride, Pantry, Calm, Wallet, Focus, Chatter, Voyage, Boutique, Quest, Care, Vinyl, Hearth, Fernwise | MIT |
| Tactile & Dimensional | Arca UI directions (Paper Cut, Clay Dough, Hard Edge Stack, Soft Sculpt, Orbit Capsule, Aura, Clarity, Tinted Trays); 1st-Pouf; skeuomorph/ui; Retro Design System (neumorphism, glassmorphism) | Arca UI: **license unverified, used only as inspiration**; others MIT |
| Bold & Neobrutalist | neobrutalism components; RetroUI (free tier only); BoldKit | MIT (RetroUI Pro is paid and was not used) |
| Retro Desktops | 98.css, XP.css, 7.css; Retro Design System | MIT |
| Terminals & Pixel Art | NES.css; 8bitcn/ui; Retro Design System | MIT |
| Graphic Design Movements | Overprint (free template, MIT); Retro Design System (Swiss, Bauhaus, Memphis, Risograph, Pop Art, Op Art, Grid Paper, Blueprint/CAD, Flat 2013 …) | MIT |
| Sci-Fi & Neon | augmented-ui; Retro Design System; daisyUI; tweakcn | BSD-2-Clause; MIT; MIT; Apache-2.0 |
| Community Presets | tweakcn presets (Vintage Paper, Claymorphism, Notebook, Caffeine …) | Apache-2.0 |
| Multi-Theme Kit Palettes | daisyUI themes (Cupcake, Bumblebee, Retro, Synthwave, Coffee …) | MIT |

Reference only, nothing adopted: Uiverse Design (has premium entries), Mobbin, 21st.dev, Rough Notation,
Open Props, Radix Themes. Strict Themes was not used because its theme list could not be verified.
**Skeleton themes are deliberately excluded.** Brand-named presets (for example themes named after companies)
were skipped.

## Third-party notices

Colour values in the Multi-Theme Kit Palettes family (`g-kp-*` in `src/theme_gallery.ts`) are adapted from daisyUI:

> MIT License
>
> Copyright (c) 2020 Pouya Saadeghi
>
> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
> documentation files (the "Software"), to deal in the Software without restriction, including without limitation
> the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and
> to permit persons to whom the Software is furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all copies or substantial portions
> of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO
> THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
> AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF
> CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS
> IN THE SOFTWARE.

Colour values in Vampire Night (`g-kp-vampire`) are adapted from the Dracula colour scheme, under the same MIT
terms as above with this copyright line:

> Copyright (c) 2023 Dracula Theme

Colour values in Tufte Handout and Tufte Handout Dark (`g-ed-tufte`, `g-ed-tufte-dark`) are adapted from Tufte CSS,
under the same MIT terms as above with this copyright line:

> Copyright (c) 2014 Dave Liepmann

Colour values in Retro Arcade (`g-cp-retro-arcade`) are adapted from the Solarized palette, under the same MIT
terms as above with this copyright line:

> Copyright (c) 2011 Ethan Schoonover

Colour values in the themes whose `inspiredBy` credit reads "adapted from tweakcn presets" are adapted from
[tweakcn](https://github.com/jnsahaj/tweakcn) theme presets, licensed under the Apache License, Version 2.0. The
values were modified (lightness shifted where needed for WCAG contrast) and mapped onto Folio's palette tokens; no
tweakcn code was copied. A copy of the license is in [`docs/licenses/Apache-2.0.txt`](licenses/Apache-2.0.txt).
tweakcn publishes no NOTICE file.

## Fonts

Themes name font stacks only; nothing is downloaded or bundled except Looseleaf's Kevin Sans, which already
ships with the app. A stack's first choices are used when the user has them installed, and every stack ends in a
common system font, so layouts are tested with the fallbacks.
