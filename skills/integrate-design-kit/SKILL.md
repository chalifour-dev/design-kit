---
name: integrate-design-kit
description: Adopt the design kit (github:chalifour-dev/design-kit) in an existing web or Flutter app. Installs the kit, runs `design init`, fixes design.config.json to the app's real layout, maps the app's existing colours, spacing and type into DTCG tokens, writes contracts for the components the app already has, wires the specimen page and visual scenarios, and turns on the CI gate and portal. Use when the user asks to add, set up, install, adopt or integrate the design kit, design tokens, the `design` CLI or design-gate screenshots in their app.
---

# Integrate the design kit into an existing app

The kit gives a repository DTCG tokens generated into CSS, TypeScript and
Dart; component and pattern contracts in a registry; the `design` CLI;
before/after screenshots on every pull request; and a generated portal. Its
platforms are **web** and **Flutter**.

Adopting it in an app that already exists is mostly *mapping*, not
scaffolding: the app already has colours, spacing, a button, a build. The
goal of this skill is a first pull request in which

- `design check` passes,
- the tokens describe the app's **current** look (no visual change yet),
- the app's real components have contracts that point at their real files,
- `design visual` captures at least one component and one screen per
  platform, and
- the gate, report and portal workflows are in place.

Restyling the app onto the tokens comes after, one component per pull
request, so each screenshot diff is small enough to review.

The kit's own docs are the reference; read them from the installed package
(`node_modules/@chalifour-dev/design-kit/docs/`) rather than guessing:
`cli.md` (every command and `design.config.json` field), `visual-testing.md`,
`workflows.md`, `portal.md`.

## Ground rules

- **Never overwrite the app's files to make the kit fit.** `design init`
  keeps every file that exists; don't pass `--force` unless the user asks.
- **No visual change in the adoption pull request.** Tokens start as the
  values the app uses today. If you find inconsistencies (seven greys, three
  button radii), list them for the user; don't fix them here.
- **Propose, don't approve.** Contract and token *names* are design
  decisions. Write them, then show the user the list and ask before you
  commit (see step 9).
- **Never edit a generated file** (`<tokens>/build/**`, the Dart tokens,
  `<contracts>/build/registry.json`). Change the source and run
  `design generate`.
- Use the app's package manager everywhere below: `npx design`,
  `pnpm exec design` or `yarn design`.

## Step 1. Survey the app

Read before you write. Record the answers; every later step uses them.

| Question | Where to look |
|---|---|
| Which platforms? | `package.json` with a web framework → web; `pubspec.yaml` with `flutter:` → Flutter. A monorepo can have both, in different directories. |
| Package manager and Node | The lockfile (`pnpm-lock.yaml`, `yarn.lock`, `package-lock.json`). The kit needs Node 22 or later; check `.node-version`, `.nvmrc`, `engines`, CI. |
| Where is the root? | `design.config.json` goes at the **repository root**, with the kit as a dev dependency of the root `package.json`. A Flutter-only repository still needs a root `package.json` for the CLI. |
| Web: framework, build command, output dir | `scripts.build`, and the framework config (`vite.config.*` → `dist`, Astro → `dist`, Next.js static export → `out`, SvelteKit static adapter → `build`). |
| Web: is the build static? | The capture serves the built output as static files and requests `/design/` as `design/index.html`. There is no SPA fallback and no server. See [references/web.md](references/web.md) if the app is server-rendered or a client-only SPA. |
| Web: component and page files | The directories and extensions (`.tsx`, `.vue`, `.svelte`, `.astro`, `.html`). |
| Flutter: app and component library | The app package and, if separate, the package its shared widgets live in (`packages/ui`, `lib/widgets`). |
| Existing tokens | CSS custom properties, a Tailwind theme, SCSS variables, a `theme.ts`, a Flutter `ThemeData`/`ColorScheme`/`ThemeExtension`, a Figma token export. |
| Themes | Does the app have dark and light? How does it switch (`data-theme`, a class, `prefers-color-scheme`, `ThemeMode`)? |
| Existing components | The shared button, field, card, dialog, list row... Their props and variants. |
| Catalogue | Storybook or Widgetbook already present? |
| CI | GitHub Actions? The default branch name? Is the kit repository private for this user? |

If the repository is not on GitHub Actions, the CLI and the portal still
work; skip the workflow part of step 8 and tell the user.

## Step 2. Install the kit

Pin a released tag. Find the latest:

```bash
git ls-remote --tags https://github.com/chalifour-dev/design-kit 'v*' | sort -t/ -k3 -V | tail -1
```

```bash
npm install --save-dev github:chalifour-dev/design-kit#vX.Y.Z   # or pnpm add -D / yarn add -D
npx design kit                                                  # prints the kit's dir and version
```

If the install fails with a permission error, the user is on a private
fork: they need a token (see `docs/workflows.md`, "A private copy of the
kit"). Ask them; don't invent credentials.

## Step 3. Run `design init`

Pass what the survey found. Paths are relative to the repository root.

```bash
npx design init --platforms web,flutter \
  --web apps/web --flutter apps/mobile --flutter-library packages/ui \
  --name "Acme" --branch main --json
```

- `--platforms`: only those the app has.
- `--web`, `--flutter`: the project directories (default `.`).
- `--flutter-library`: the package holding shared widgets, if not the app.
- `--tokens`, `--contracts`: default `design-system/tokens` and
  `design-system/contracts`. Keep the defaults unless the app has a
  convention.
- `--branch`: the default branch, used by the portal workflow.

Read the JSON: every file is `created` or `kept`. A `kept` file already
existed and was not touched; check it is what the kit expects. `next` lists
what is left; this skill covers all of it.

## Step 4. Make `design.config.json` match the app

`init` guesses conventional paths. Open the file and correct every one
against the survey; `loadConfig` rejects missing required fields but
cannot know a path is wrong.

Web (`platforms.web`):

| Field | Set it to |
|---|---|
| `build` | The command that builds the static site, runnable from the repo root. |
| `dist` | The build's output directory. Must contain `index.html` after `build`. |
| `specimens` | The URL path of the specimen page (step 7), default `/design/`. |
| `scenarios` | The module exporting `screens` (init wrote a stub). |
| `components`, `pages`, `source` | The real directories. The portal's health page scans them. |
| `extensions` | The component/page file extensions, e.g. `[".tsx"]`. **Default is `[".astro"]`**; set it for any other framework. |
| `uiPaths` | Every directory whose change should trigger a capture: components, pages, styles, the tokens import. Too narrow means a visual change ships without screenshots. |

Flutter (`platforms.flutter`):

| Field | Set it to |
|---|---|
| `project` | The app package directory (where `flutter test` runs). |
| `library` | The shared-widget package (same as `project` if there isn't one). |
| `components` | The directory of shared widgets inside the library. |
| `app` | The app code where escape hatches are forbidden (usually `<project>/lib`). |
| `tokens` | Where the generated Dart goes, inside the library, e.g. `packages/ui/lib/src/theme/tokens.g.dart`. |
| `scenarios` | The test file calling `runVisualCapture` (init wrote a stub). |
| `uiPaths` | The library's and app's `lib/` directories, at least. |
| `version` | The Flutter version the app pins (from `.fvmrc`, CI, or `flutter --version`). |

Top level:

- `cssPrefix`: default `ds` gives `--ds-color-ink`. Pick another if the app
  already has `--ds-*` properties.
- `themes`: the app's real themes, lowercase, default first. A light-only
  app uses `["light"]` and deletes `color.dark.json` (and any other
  `*.dark.json`). Every themed file needs a sibling for every theme with the
  same token paths.
- `repository`, `icon`: set if known; the portal uses them.

Then run `npx design check`. It must pass on the starter files before you
change any tokens, so later failures are yours.

## Step 5. Map the app's existing styles into tokens

Read [references/tokens.md](references/tokens.md) for the DTCG format, the
types the validator accepts and how to extract values from CSS, Tailwind and
Flutter themes.

The shape of the work:

1. Collect every colour, length, radius, duration, easing, shadow and type
   style the app uses, from its theme files first and then from component
   styles.
2. Put raw values in `<tokens>/src/primitive/*.json` (the palette, the
   spacing scale) and **roles** in `<tokens>/src/semantic/*.json`
   (`color.canvas`, `color.ink`, `color.accent`, `space.md`), the semantic
   ones aliasing primitives with `{color.neutral.950}`. Code uses semantic
   tokens only.
3. Keep the starter's semantic names (`color.canvas`, `color.surface`,
   `color.ink`, `color.ink-2`, `color.stroke`, `color.accent`,
   `color.on-accent`, `space.*`, `radius.*`, `type.*`) where the app has the
   same role, so agents and the portal speak one vocabulary. Rename or remove
   starter tokens the app has no use for; the starter button contract names
   some of them, so update it in the same change.
4. Values are today's values. A primary colour of `#2563eb` stays
   `#2563eb`.
5. `npx design generate`, then `npx design check`.
6. Import the output: web links `<tokens>/build/css/tokens.css` (copied or
   imported into the build so it ends up in `dist`); Flutter imports the
   generated Dart from the library. Don't rewrite components onto the tokens
   yet unless it is a one-line swap with identical values.

## Step 6. Write contracts for the components the app has

Start with three to six components the app uses most (button, text field,
card, dialog...), not all of them. For each:

1. `npx design search <name>` to be sure it isn't already there.
2. Copy `<contracts>/components/button.json` as a template. The schema is
   `node_modules/@chalifour-dev/design-kit/contracts/schema/component.schema.json`;
   every top-level field in it is required except `category` and
   `tileScenarios`, and no extra fields are allowed.
3. Describe the component **as it is**: its real variants, sizes, states
   (`default hover pressed focused disabled loading selected error`), props
   with their real names and types, the tokens it uses (after step 5),
   keyboard and accessibility behaviour, at least one `examples` and one
   `prohibited` entry.
4. For each platform, `implemented` with `path` (the real file), `symbol`
   (the exported class/component name) and `catalogue` (Widgetbook path
   `<folder>/<component>` on Flutter, the specimen-page anchor such as
   `/design/#button` on web), or `planned` / `not-applicable` with a `note`.
   `platforms` lists exactly the platforms in `design.config.json`; the
   registry narrows the schema to them, so a web-only app has only `web`.
5. Props that let a caller override styling (a raw `padding`, `color`,
   `style`) get `"escapeHatch": true`. If the app already passes them
   outside the library, add an `exceptions` entry per file with the reason,
   so `design check` passes and the debt is visible.
6. Add `visualScenarios`, `<component>/<state-or-variant>` ids such as
   `button/primary`, listing the platforms that render them.

If the app's button is not what the starter `button.json` describes, edit
that file rather than adding a second button contract.

Run `npx design generate && npx design check` after each contract.

## Step 7. Wire the visual capture

Every registry scenario must render on each platform it lists, or the
capture fails. Read the platform reference before writing code:

- Web: [references/web.md](references/web.md). A specimen page at
  `platforms.web.specimens` with one `[data-theme]` block per theme, each
  holding one `[data-scenario="<id>"]` per scenario; `screens` in the
  scenarios module for whole pages; fonts served from the build, no network.
- Flutter: [references/flutter.md](references/flutter.md). The
  `design_capture` dev dependency, a specimen per scenario in
  `runVisualCapture`, screens pumped with fakes.

Then capture and look at the result:

```bash
npx design setup                                           # once, web: the pinned Chromium
npx design visual --out /tmp/design-head --build           # add --platforms web or flutter to narrow
```

Open a few PNGs under `/tmp/design-head/<platform>/` and check they show
the component in the right theme, with the app's font, not a fallback or
a blank page. If you cannot view images, say so to the user instead of
claiming they look right. A capture that fails twice-identical rendering
means something reads the clock, a random value or an animation; fix the
specimen, don't retry.

## Step 8. CI and portal

`init` wrote `.github/workflows/design-gate.yml`, `design-report.yml` and
`design-portal.yml`, pinned to the kit's tag. Check:

- `design-portal.yml` triggers on the right default branch.
- If Storybook or Widgetbook exists, set the portal caller's `catalogues`
  input to the command that builds them into `platforms.<p>.catalogue`, and
  set `catalogue` in the config. Story ids must be the scenario id with
  `/` as `--` (`button--primary`); see `docs/portal.md`.
- `npx design portal --out /tmp/design-portal` builds locally.

Tell the user what only they can do in GitHub settings: make
`design / gate` a required check, turn on Pages with "GitHub Actions" as
source (or host the portal themselves, `docs/portal.md`), and add a
`DESIGN_KIT_TOKEN` secret if the kit is a private fork.

## Step 9. Verify and hand over

Run, and fix until each passes:

```bash
npx design generate          # then: git status shows no unexpected changes on a second run
npx design check
npx design visual --out /tmp/design-head --build
npx design portal --out /tmp/design-portal
```

Also run the app's own build, lint and tests; the token import must not
break them.

Commit the generated files with their sources. Then report to the user:

- what was added, and the config fields you set and why;
- the token and contract names you chose, as a short list to approve
  (they are design decisions);
- the inconsistencies you found while mapping styles (near-duplicate
  colours, off-scale spacing) as candidate follow-ups, not fixes;
- the components not yet under contract;
- the GitHub settings they need to change;
- the next step: move one component at a time onto semantic tokens, each
  pull request's screenshot report showing the change. `RULES.md` (written
  next to the tokens) is what agents follow from now on; suggest linking it
  from the app's `AGENTS.md` or `CLAUDE.md`.

## When something fails

| Symptom | Cause |
|---|---|
| `No design.config.json above ...` | Running outside the repo root, or init not run. |
| `platforms.web.X is required` | A required field is missing in the config. |
| `tokens` step fails "stale" | A generated file was edited or not regenerated. `design generate`. |
| Token validation: themes differ | A `*.dark.json` and `*.light.json` don't define the same paths. |
| `contracts` step fails | Schema error; the message names the field. Common: an extra field, a missing `prohibited`, a platform `implemented` without `path`/`symbol`/`catalogue`. |
| `usage` step fails | App code passes an escape-hatch prop. Add a contract `exceptions` entry or stop passing it. |
| Web capture: `dist is missing` | `platforms.web.dist` is wrong, or `build` writes elsewhere. |
| Web capture: `loads ... from the network` | A font, stylesheet or script comes from a CDN. Serve it from the build. |
| Web capture: `expected one specimen on /design/, found 0` | The specimen page lacks exactly one `[data-scenario="<id>"]` inside that theme's `[data-theme]` block. |
| Web capture: `/design/ answered 404` | The build does not emit `<dist>/design/index.html`. |
| Flutter: `No specimen for registry scenario <id>` | A registry scenario lists `flutter` but `specimens` has no entry for its id. |
| `renders differently on a second identical run` | The render reads the clock, randomness or a running animation. |
