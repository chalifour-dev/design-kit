# Design: the kit's own UI

How the portal (`portal/`) looks and why. This file covers the kit's own
interface only. A consuming repository's design system is its tokens and
`design-system/RULES.md`, and the portal never styles itself with those
(their names differ from one design system to the next).

## Density

The portal is a desktop documentation site that people read with a mouse.
It uses a desktop scale, not a phone scale. 17px text and 44px controls are
touch sizes; on a desktop they make every element look oversized and flatten
the hierarchy.

| Role | Size | Custom property |
|---|---|---|
| Navigation, buttons, inputs, selects, tables, cards | 14px | `--p-type-ui-font-size` |
| Labels, table headers, footer | 13px | `--p-type-ui-sm-font-size` |
| Metadata, status pills | 12px | `--p-type-meta-font-size` |
| Prose | 15px, line-height 1.6 | `--p-type-body-font-size` |
| Lede, h3 | 16px | `--p-type-title-font-size` |
| h2 | 22px | `--p-type-title-lg-font-size` |
| h1 | 36px (28px under 640px) | `--p-type-display-font-size` |
| Inline code | 0.875em of the text around it | `--p-type-code-font-size` |
| Control height | 32px; 44px on a coarse pointer | `--p-control-height` |

- Hierarchy comes from contrast. Headings are well above the 14px chrome (h1 is at least twice its size), and chrome stays small and quiet. Don't make controls larger to give them weight.
- Weights: 400 for text, 600 for headings and emphasis, 700 for h1 and the brand only. Manrope at 800 looks crowded.
- Touch targets: WCAG 2.2 AA requires 24px, so 32px controls meet it. The 44px size applies under `@media (pointer: coarse)` only.
- Inline code scales with the text around it (`em`), so it never shrinks in the middle of a sentence.

## Surfaces

- Separate areas with fill (`--p-color-panel`, `--p-color-raised`) before adding borders. A border on every surface makes the page look busy.
- Use `--p-color-ink-2` and `--p-color-ink-3` for secondary text rather than smaller sizes below 12px.

## Rules for changing the portal's CSS

- Use only the custom properties at the top of `portal/src/styles/portal.css`. Add a property there instead of writing a literal.
- When you add a property to the density table above, update it here in the same change.
- The `density` tests in `portal/test/axe.test.mjs` measure the built pages: body text 15–16px, chrome at most 14px and 36px tall, inline code 0.8–1x its text, h1 at least 28px, and 44px controls on touch. If a change needs to break one of these, change this file and the test together, and say why.
- Before finishing a visual change, take screenshots at 1280px and 390px (`portal/scripts/screenshots.mjs`) and look at them. If the change copies a reference site, measure its computed sizes rather than eyeballing them.
