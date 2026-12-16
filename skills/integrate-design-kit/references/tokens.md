# Mapping an app's styles into kit tokens

The sources are DTCG JSON under `<tokens>/src/`. `design generate` validates
them (`tokens/scripts/validate.mjs` in the kit) and writes CSS custom
properties, TypeScript and Dart into `<tokens>/build/` and the Flutter
`tokens` path.

## Files and themes

- `primitive/*.json`: raw values (palette, size scale, weights). Code never
  reads them; generated outputs leave them out unless `emitPrimitives` in
  `design.config.json` names a group.
- `semantic/*.json`: roles that alias primitives (`color.ink`,
  `space.md`, `type.body`). These are what code uses.
- A file named `<name>.<theme>.json` belongs to that theme
  (`color.dark.json`, `color.light.json`). Files without a theme suffix are
  shared. Every themed file must define the same token paths in every
  theme listed in `themes`.
- A token path is defined once. Two files defining `color.ink` is an error.

## What the validator accepts

Each token has `$value` and a `$type`, set on it or inherited from a group.
`$description` is optional and shows in the portal and `design inspect`;
write one for every semantic token.

| `$type` | `$value` | Notes |
|---|---|---|
| `color` | `"#RRGGBB"` or `"#RRGGBBAA"` | No `rgb()`, `hsl()`, `oklch()`, named colours or 3-digit hex. Convert. Alpha goes in the last two digits (`#00000066` is 40% black). |
| `dimension` | `{"value": 16, "unit": "px"}` | Pixels only. Convert `rem` at the app's root size (usually 16px). Flutter logical pixels map 1:1. |
| `duration` | `{"value": 120, "unit": "ms"}` | Milliseconds only. |
| `cubicBezier` | `[0.2, 0, 0, 1]` | Named CSS easings: `ease` = `[0.25, 0.1, 0.25, 1]`, `ease-in-out` = `[0.42, 0, 0.58, 1]`, `ease-out` = `[0, 0, 0.58, 1]`, `ease-in` = `[0.42, 0, 1, 1]`. Flutter `Curves.easeOut` is `Cubic(0.0, 0.0, 0.58, 1.0)`, and other `Cubic` curves read the same way. |
| `number` | a JSON number | Line heights (unitless ratio), letter spacing (a fraction of the font size: `-0.01` is `-0.01em`). |
| `fontWeight` | integer 100 to 900 | `FontWeight.w600` is `600`. |
| `fontFamily` | `["Inter", "system-ui", "sans-serif"]` | A non-empty list. |
| `typography` | `{fontSize, fontWeight, lineHeight, letterSpacing}` | All four required, usually as aliases (`"{size.16}"`). `fontFamily` may be added. |
| `shadow` | a list of `{color, offsetX, offsetY, blur, spread}` | Offsets, blur and spread are dimensions. One entry per layer. |

An alias is the whole string `"{path.to.token}"` and must point at a token
of the same type. No cycles.

## Extracting values

Find the theme sources first; only fall back to scanning component styles
for values the theme doesn't name.

**CSS custom properties.** `grep -rhoE -- '--[a-z0-9-]+:\s*[^;]+' src` lists
them. Group by what they hold. If the app switches themes by redefining
properties under a selector (`[data-theme=dark]`, `.dark`,
`@media (prefers-color-scheme: dark)`), each selector's set becomes that
theme's file.

**Tailwind.** Read `theme`/`theme.extend` in `tailwind.config.*`, or the
`@theme` block in the CSS for Tailwind 4. The app's custom colours, spacing
and radii are the primitives. If it only uses Tailwind's defaults, take the
values the app actually uses (search the class names) rather than importing
the whole default palette.

**SCSS / CSS-in-JS / `theme.ts`.** Read the variables or the theme object
the same way.

**Flutter.** Read the `ThemeData`, `ColorScheme`, `TextTheme` and any
`ThemeExtension` the app defines. `Color(0xAARRGGBB)` becomes
`"#RRGGBBAA"` (move the alpha byte to the end). `TextStyle.height` is the
line-height ratio. `letterSpacing` is in logical pixels; divide by the font
size for the token's fraction. If the app uses `ColorScheme.fromSeed`, the
colours are computed: print them from a small test
(`debugPrint(scheme.primary.toString())` for each role in each brightness)
and use those values.

**Hard-coded values.** `grep -rnoE '#[0-9a-fA-F]{3,8}\b' <source>` and, in
Dart, `Color\(0x[0-9a-fA-F]{8}\)`, show colours used outside the theme.
Don't turn each into a token. Map each to the nearest existing role, and
list the ones that don't match any as inconsistencies for the user.

## Naming

- Semantic colour names describe a role, not a hue: `canvas`, `surface`,
  `ink`, `ink-2`, `stroke`, `accent`, `on-accent`, `danger`, `success`.
  Keep the starter's names when the role matches.
- Spacing and radius use a t-shirt scale (`xs`, `sm`, `md`, `lg`, `xl`,
  `xxl`) aliasing `size.<px>` primitives.
- Path segments are lowercase letters, digits and hyphens. The generators
  turn `color.ink-2` into `--ds-color-ink-2`, `ColorTokensDark.ink2` and the
  TypeScript equivalent; two paths producing the same generated name is a
  validation error.

## Wiring the output into the app

- **Web.** Get `<tokens>/build/css/tokens.css` into the built site: import
  it from the app's global stylesheet or entry module (most bundlers resolve
  a relative CSS import), or copy it into the public directory in the build.
  The first theme is on `:root`; every theme is also on
  `[data-theme="<name>"]`. If the app switches themes another way (a `.dark`
  class), set `data-theme` where it switches, or add the attribute alongside
  the class. The TypeScript tokens are in `<tokens>/build/ts/`.
- **Flutter.** The generated file (`platforms.flutter.tokens`) defines
  `ColorTokens<Theme>`, `SpaceTokens`, `RadiusTokens`, `TypeTokens`,
  `DurationTokens`, `EasingTokens` and `ElevationTokens<Theme>` classes.
  Build the app's `ThemeData` (or a `ThemeExtension`) from them in the
  library, and have widgets read the theme, not the token classes directly.
