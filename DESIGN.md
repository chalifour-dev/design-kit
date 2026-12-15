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

The chrome sizes are measured from astryx.atmeta.com, the reference the
portal is modelled on (computed styles at 1440px, not estimated from
screenshots).

Type sizes are set in `rem`, so the whole scale follows the reader's default
font size. The pixel values below are at the browser default of 16px.

| Role | Size | Custom property |
|---|---|---|
| Navigation, sidebar, buttons, inputs, selects, tables, table headers, labels, "On this page", footer | 14px | `--p-type-ui-size` |
| Metadata, eyebrows, status pills, kbd | 12px | `--p-type-meta-size` |
| Prose | 16px, line-height 1.65 | `--p-type-body-size` |
| Lede | 18px | `--p-type-body-lg-size` |
| h3, card titles | 20px | `--p-type-title-size` |
| h2 | 30px (24px under 640px, so it stays below h1) | `--p-type-title-lg-size`, `--p-type-title-lg-compact-size` |
| h1 | 48px (30px under 640px) | `--p-type-display-size` |
| Overview hero | 44–88px, fluid | `--p-type-hero-size` |
| Code blocks | 14px; inline code 0.875em of the text around it | `--p-type-code-size` |
| Control height | 32px (28px inside a segmented control); 44px on a coarse pointer | `--p-control-height`, `--p-control-height-sm` |

- Steps on the scale are at least about 15% apart (12, 14, 16, 18, 20, 24, 30, 48), so every choice between neighbours is obvious. Don't add a 13px or 15px step; within the 14px chrome, use weight and `--p-color-ink-2` to separate labels from values.
- Hierarchy comes from contrast. Headings are well above the 14px chrome (h1 is at least twice its size), and chrome stays small and quiet. Don't make controls larger to give them weight.
- Typeface: Figtree for text, Source Code Pro for code.
- Weights: 400 for text, 500 for buttons and tile titles, 600 for headings and emphasis, 700 for h1 and the brand, 800 for the overview hero only.
- Touch targets: WCAG 2.2 AA requires 24px, so 32px controls meet it. The 44px size applies under `@media (pointer: coarse)` only.
- Inline code scales with the text around it (`em`), so it never shrinks in the middle of a sentence.
- The overview hero's large CTA (`.button--lg`, 44px) is the one deliberate exception to the 32px controls.

## Spacing

- Leave more space around a group than inside it. A heading belongs to the content below it, so it sits further from what comes before it: subheadings between blocks take `.subhead`.
- On narrow screens the header nav scrolls sideways; its right edge fades (`--p-fade-width`) so links past the edge read as more to scroll to.

## Surfaces

- Separate areas with fill (`--p-color-panel`, `--p-color-raised`) before adding borders. A border on every surface makes the page look busy.
- Use `--p-color-ink-2` and `--p-color-ink-3` for secondary text rather than smaller sizes below 12px.
- `prefers-contrast: more` raises secondary text to full ink, dividers to the strong stroke, and gives fill-only surfaces an ink edge. `forced-colors: active` outlines states that were shown only by fill.

## Motion

- Animate `transform` and `opacity`, not layout properties such as `left` or `width`. Every transition is turned off under `prefers-reduced-motion: reduce`.

## Rules for changing the portal's CSS

- Use only the custom properties at the top of `portal/src/styles/portal.css`. Add a property there instead of writing a literal.
- When you add a property to the density table above, update it here in the same change.
- The `density` tests in `portal/test/axe.test.mjs` measure the built pages: body text 15–16px, navigation, sidebar, controls and tables at most 14px, controls at most 36px tall, inline code 0.8–1x its text, h1 at least 28px and larger than every h2 at 390px, and 44px controls on touch. Other tests check that type follows the root font size and that `prefers-contrast: more` raises secondary text. If a change needs to break one of these, change this file and the test together, and say why.
- Before finishing a visual change, take screenshots at 1280px and 390px (`portal/scripts/screenshots.mjs`) and look at them. If the change copies a reference site, measure its computed sizes rather than eyeballing them.
