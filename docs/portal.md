# Portal

The portal is the design system's documentation site: foundations, the
component index, each component with its Flutter and website renderings side by
side, patterns, a coverage matrix and the system's health. It is the
kit's `portal/` (an Astro static site), built by `design portal`, and is
generated on every build from the registry, the token build and the
contracts. Nothing in it is written by
hand, and no page shows a screenshot of one platform in place of the other.

## What each page is generated from

| Page | Source |
|---|---|
| Foundations | `<tokens>/build/css/tokens.css`: every custom property, with its value per theme, grouped as colours, type, space, radius, motion and elevation |
| Components | `<contracts>/build/registry.json` and each component's contract file |
| Component detail | the contract (purpose, variants, sizes, states, props, slots, keyboard, accessibility, tokens, examples, `prohibited`), the registry's platform entries and exceptions, and the two catalogue builds |
| Patterns | each pattern contract in `<contracts>/patterns` and matching entries in the catalogue manifests |
| Coverage | every registry visual scenario, by platform, against the catalogue builds |
| Health | the registry, the component sources and routes it should cover, the visual scenarios, the UI source, and the catalogue builds |

Every page's footer carries the source commit (`SOURCE_SHA`, else
`git rev-parse HEAD`) and the registry's source hash. The portal styles itself
with its own palette (light by default, with a dark theme) and bundled fonts
(Figtree, Source Code Pro), so it needs nothing from the repository's CSS.

The component and pattern pages share a sidebar listing every component or
pattern, with a search that filters it; long pages get an "On this page" rail
built from their section headings. The components index groups its tiles, and
the sidebar its links, by each contract's optional `category` (A to Z, with
components that have none under Other last; without any category, one
alphabetical list).

To choose a component's tile previews, add a top-level `tileScenarios` array
to its contract, for example `["button/secondary", "button/primary"]`. The
array must contain at least one entry. Use unique, full IDs from that
contract's `visualScenarios`. The tile displays the available selections in
array order and loads them lazily in the portal's theme. For each selected ID
it uses Storybook if embeddable, then Widgetbook, and skips the ID if neither
can embed it. If `tileScenarios` is omitted, the tile uses the first
embeddable Storybook scenario in registry order, then the first embeddable
Widgetbook scenario. A tile with no renderable preview shows the implementation
symbols or the component ID. The tile's scenario count includes every declared
scenario.

Usage code is generated from each contract's `examples`: a Flutter
`AppButton(...)` call and a website `<Button ... />` element. A platform that
does not render an example's variant gets a sentence saying so, not a snippet.
The do and don't lists are the variants' `use` and the contract's
`prohibited`.

## Previews

A component page embeds both catalogues' rendering of the selected visual
scenario, chosen by its registry scenario id:

| Catalogue | URL |
|---|---|
| Storybook (website) | `/storybook/iframe.html?id=<story id>&viewMode=story&globals=theme:<dark\|light>` |
| Widgetbook (Flutter) | `/widgetbook/#/?path=<path>&theme={name:<Dark\|Light>}&preview` |

The theme names are `themes` from `design.config.json` (title case for
Widgetbook). The story id is the scenario id with its slash as `--`
(`button/primary` → `button--primary`); name stories that way. The Widgetbook
path comes from the `scenarios` object inside `scenarios.json` in the Widgetbook
build when there is a mapping; without it, the path is the component's registry
`platforms.flutter.catalogue` followed by the scenario's second segment
(`controls/appbutton/primary`). Both rules live in
`portal/src/lib/previews.mjs`, and its tests pin them.

The Scenarios section lists each registry scenario with its description. Its
links update both previews and the page's `scenario` query parameter. The first
registry scenario is selected by default. Both previews follow the header theme
toggle, and a valid `preview-theme` query parameter sets their initial theme.
Under 900px the previews stack behind Flutter and Website tabs (arrow keys
move between them). Each preview is in one of four states:

| State | Shown when |
|---|---|
| embedded | the catalogue build is present and lists the scenario (or has no index to check) |
| not built | the catalogue was not part of this portal build |
| not in catalogue | the registry lists the scenario for the platform but the supplied build does not render it |
| no scenario | the registry does not list the scenario for this platform |

### Pattern card previews

For a pattern contract with ID `<pattern-id>`, publish the key
`pattern-<pattern-id>/default` in each catalogue that renders the pattern:

- In Storybook, give the story meta the ID `pattern-<pattern-id>` and export
  `Default`. Check that the build's `index.json` has the story
  `pattern-<pattern-id>--default` under `entries`. Use the `theme` global to
  apply the configured theme to the story.
- In Widgetbook, publish `scenarios.json` beside `index.html` in the build.
  Map the pattern key to the actual use-case path from Widgetbook and use
  `theme` to map portal themes to the names registered with the theme addon.
  For example:

  ```json
  {
    "theme": { "dark": "Dark", "light": "Light" },
    "scenarios": {
      "pattern-one-primary-action/default": "patterns/one-primary-action/profile-settings"
    }
  }
  ```

Each matching build supplies one labelled, illustrative preview. A missing
manifest or key leaves that slot out. The card's text and detail link remain
available with or without previews. Consumers keep their existing pattern
contracts and component scenarios. If a component already registers the same
key on a platform, that platform's entry remains a component preview and the
pattern skips that slot. The other platform can still supply the pattern
preview. Use distinct keys when publishing both previews in the same catalogue.

For Open Assistant and other consumers, add the matching stories and use cases
to the consumer's catalogue source and publish the manifests with those builds.
Pass the build directories to `design portal` or configure
`platforms.web.catalogue` and `platforms.flutter.catalogue` in
`design.config.json`. The live Open Assistant manifests were unavailable for
verification. Its cards can show previews once its catalogue builds include
the matching entries.

### Build the One primary action example

From the root of a disposable kit checkout, use Node 22+, the pnpm version
pinned in `package.json`, and Flutter 3.41+ on PATH. The opt-in builds use the
example button in a profile settings screen with **Save changes** and **Cancel**.

```bash
pnpm install --frozen-lockfile

preview_dir=$(mktemp -d)
export STORYBOOK_DIR="$preview_dir/storybook"
(
  cd example/catalogues/storybook
  npm install --no-package-lock
  npm run build -- --output-dir "$STORYBOOK_DIR"
)

export WIDGETBOOK_DIR="$PWD/example/catalogues/widgetbook/build/web"
(
  cd example/catalogues/widgetbook
  cp ../../flutter/lib/src/components/app_button.dart lib/
  flutter build web --no-web-resources-cdn --no-wasm-dry-run
  cp web/scenarios.json build/web/
)

node cli/bin/design.mjs --root example portal --out "$preview_dir/site" \
  --storybook "$STORYBOOK_DIR" --widgetbook "$WIDGETBOOK_DIR"
python3 -m http.server 4321 -d "$preview_dir/site"
```

Open `http://localhost:4321` and choose **Patterns** in the main navigation.
On **One primary action**, both previews should show the two actions. In
browser devtools, look for the story under `#storybook-root` and a Flutter
view in the Widgetbook frame at the mapped use-case path. Toggle the portal
theme to check the Storybook global and Widgetbook theme group in the iframe
URLs. Widgetbook loads a new frame for the new theme.

For a quick review with lightweight fixtures and no catalogue toolchains,
run this from the same checkout after installing the kit's dependencies:

```bash
preview_dir=$(mktemp -d)
node portal/test/catalogue-fixtures.mjs "$preview_dir/site"
python3 -m http.server 4321 -d "$preview_dir/site"
```

## Health

Every figure is measured when the portal builds. The target is 100% on each
coverage figure and zero unauthorized values, additions and undocumented
differences.

| Figure | Numerator | Denominator |
|---|---|---|
| Template coverage, Flutter | routed screens whose file builds on one of `platforms.flutter.templates` | the `…Screen` classes `platforms.flutter.router` constructs (not measured without a router) |
| Template coverage, website | pages that import a layout from a `layouts/` directory | pages (`platforms.web.extensions`) under `platforms.web.pages`, without the specimen page |
| Registry coverage, Flutter | discovered widgets with a registry contract | `StatelessWidget` and `StatefulWidget` classes under `platforms.flutter.components` |
| Registry coverage, website | discovered components with a registry contract | files (`platforms.web.extensions`) under `platforms.web.components` |
| Full-screen scenario coverage | routed screens with a `screen/*` scenario (`platforms.<p>.scenarios`) | routed screens, as for template coverage |
| Component scenario coverage | implemented components with a scenario on the platform | implemented components on the platform |
| Rendered scenarios | scenarios the catalogue build lists | scenarios the registry lists for the platform |
| Unauthorized values | colour literals (`Color(0x…)`, `Color.from…`, `Colors.*` but `transparent`; hex, `rgb()`, `hsl()`) outside comments | Dart under `platforms.flutter.app` and the library's `lib`, without generated files and `platforms.flutter.ignoreValues`; web source files under `platforms.web.source` |
| Unauthorized additions | discovered components without a contract | |
| Platform differences | components implemented on one platform only, and scenarios listed for only some implementing platforms; documented when the scenario or the missing platform has a `note` | |
| Approved exceptions | registry `exceptions` | |

Rendered scenarios read "Not measured" when the catalogue is not in the build.
Size and duration literals are not counted: nothing tells a layout constraint
or a timeout from a design value, so the page lists them under "Not measured".

## Build

```bash
npx design portal --out portal-dist                        # serve portal-dist at /
npx design portal --out portal-dist --base /my-repo/       # served under /my-repo/
npx design portal --out portal-dist --storybook storybook-static --widgetbook build/web
```

Each catalogue comes from `--storybook <dir>` and `--widgetbook <dir>`, else
from `platforms.web.catalogue` and `platforms.flutter.catalogue` when built;
`none` leaves one out. They are copied into `<out>/storybook` and
`<out>/widgetbook`, so one origin serves all three and the iframes work under
one Content-Security-Policy. A Widgetbook build's `<base href>` is rewritten to
`<base>/widgetbook/`.

Build Widgetbook with `--no-web-resources-cdn`: the nginx template's policy
allows scripts only from the portal's origin, so CanvasKit from Google's CDN
is refused and the Flutter preview stays blank.

## Hosting

GitHub Pages is the default: the `design-portal.yml` workflow that `design
init` writes calls the kit's reusable `portal.yml`, which builds the portal
under the Pages base path on every push to the default branch and deploys it,
and builds it as an artifact on pull requests. Turn Pages on in the
repository's settings with "GitHub Actions" as the source. Pages on a private
repository needs a paid plan, and a Pages site is public unless the plan
offers access control.

To host it yourself, copy the kit's `templates/portal-hosting` into the
repository: a `Dockerfile` (nginx serving the built portal),
`nginx/portal.conf` (a strict Content-Security-Policy, `/healthz`, caching),
and Kubernetes manifests (`kubernetes/base`, an example overlay that pins the
image tag and host, and an Argo CD `Application`). Put authentication in
front of the Ingress if the portal should not be public.

```bash
npx design portal --out deploy/portal/dist
docker build -t design-portal deploy/portal
docker run --rm -p 8080:8080 design-portal
```

## Tests

The kit's `pnpm test:portal` needs no Flutter and no Storybook. It builds the
portal for `example/` and checks that the generation is byte-for-byte
deterministic, that every registry component, scenario and pattern has a page
or entry, the two URL rules, the health figures, base-path links, and runs
axe-core over every page in each theme at 1280px and 390px.
