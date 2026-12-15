# The `design` CLI

`design` is the command-line entry point to the design system. It searches and
inspects the registry, regenerates and checks the generated files, maps a
change to the components and scenarios it affects, and runs the visual
captures and comparison. It is written for both people and agents: every
command prints readable text, and one JSON document with `--json`.

It is the `design` bin of `@chalifour-dev/design-kit`. The CLI itself is
`cli/` (Node standard library only); it runs the kit's scripts rather than
re-implementing them: `tokens/scripts/build.mjs`,
`contracts/scripts/registry.mjs` and `usage.mjs`, `visual/capture/flutter.sh`
and `web.mjs`, `visual/scripts/compare.mjs` and `summary.mjs`, and
`portal/scripts/build.mjs`.

Every script reads where the repository keeps its design system from
`design.config.json` at the repository root (below); none names an app path.

```bash
npx design search button              # or pnpm exec design, yarn design
npx design inspect button --json
npx design check
```

`DESIGN_KIT=<dir>` makes the CLI use another checkout of the kit's scripts.

## Global options

| Option | Effect |
|---|---|
| `--json` | Print one JSON document on stdout instead of text. Captures streamed by `visual` go to stderr so stdout stays one document. |
| `--root <dir>` | The repository root. Defaults to the nearest directory above the working directory that holds `design.config.json`. |
| `--help`, `-h` | Print usage. |

The CLI never uses the network. The same repository state and arguments give
the same output and exit code; results are sorted, never in file-system or
hash order.

## `design.config.json`

The one file that ties the tools to a repository. Paths are relative to the
repository root. Only the `flutter` and `web` platforms are supported; a
repository lists the ones it has.

`design init` writes one.

| Field | Meaning |
|---|---|
| `name` | The design system's name, shown by the portal. Default: the repository directory's name. |
| `icon` | The app's icon (`.svg`, `.png` or `.webp`). The portal shows it as its brand, in place of the name, and as the favicon. Optional. |
| `repository` | The repository's web URL; the portal links sources to `<repository>/blob/<commit>/<path>`. Optional. |
| `tokens` | The token directory: DTCG sources in `src/`, CSS and TypeScript generated into `build/`. |
| `contracts` | The contract directory: `components/`, `patterns/`, and the generated `build/registry.json`. |
| `themes` | Theme names. A token file named `<name>.<theme>.json` belongs to that theme; the first is the default. |
| `cssPrefix` | The prefix of every CSS custom property (`--<prefix>-color-ink`). Default `ds`. |
| `emitPrimitives` | Primitive token groups (dotted paths, such as `color.accent`) generated as their own CSS and Dart groups, for code that picks a primitive at run time (a user-chosen accent). Default none: only semantic tokens are generated. |
| `screenInventory` | The Markdown screen inventory `search` reads screens from. Optional. |
| `platforms.<p>.uiPaths` | Paths whose change affects every scenario of the platform (`affected`). |
| `platforms.<p>.scenarios` | The platform's own scenario list: the Flutter test file that calls `runVisualCapture`, or the website module exporting `screens`. |
| `platforms.<p>.catalogue` | The built Storybook (web) or Widgetbook (flutter) the portal embeds. Optional. |
| `platforms.flutter.project`, `.library`, `.components`, `.app` | The Flutter project, its component library package, the library's components directory, and the app code where escape hatches are forbidden. |
| `platforms.flutter.tokens` | Where the generated Dart tokens go. |
| `platforms.flutter.router`, `.templates`, `.ignoreValues` | For the portal's health page: the router file, the page templates a screen can build on, and paths whose colour literals are not counted. Optional. |
| `platforms.web.project`, `.build`, `.dist` | The website project, the command that builds it, and the built site the capture serves. |
| `platforms.web.specimens` | The catalogue page: each theme in a `data-theme` element, each scenario in a `data-scenario` element. |
| `platforms.web.components`, `.pages`, `.source` | For the portal's health page: component and page directories, and the source scanned for colour literals. |
| `platforms.web.extensions` | The file extensions of web components and pages. Default `[".astro"]`. |
| `platforms.flutter.version` | The Flutter version the gate's capture uses. Default the latest stable. |

## Exit codes

| Code | Meaning |
|---|---|
| `0` | Success. |
| `1` | A step failed: a check, a generator, a capture or a comparison (including a `fail` gate). |
| `2` | Usage error: unknown command or option, missing or invalid argument, missing `--root`. |
| `3` | `inspect` found no entry, or the id is ambiguous. |
| `4` | `affected` could not run git, or a commit does not exist. |

## JSON envelope

Every `--json` document is an object with `command`, `ok` (`exitCode === 0`),
`exitCode`, then the command's fields below. A usage error prints
`{"ok": false, "exitCode": 2, "error": "..."}`. Without `--json`, errors go to
stderr prefixed `design:`.

## Commands

### `init`

```
design init [--platforms web,flutter] [--name <name>] [--web <dir>] [--flutter <dir>]
            [--flutter-library <dir>] [--tokens <dir>] [--contracts <dir>] [--branch <name>] [--force]
```

Scaffolds the design system in the current directory (or `--root`), in order:
`design.config.json`, starter tokens (a small palette, two themes, space,
radius, motion and type), an example `button` contract with every platform
`planned`, `patterns/README.md`, the rules (`<tokens>/../RULES.md`), the caller
workflows (`.github/workflows/design-gate.yml`, `design-report.yml`,
`design-portal.yml`, pinned to this kit's version) and a scenario stub per
platform. `--platforms` defaults to the existing config's platforms, else
`web`; `--web` and `--flutter` name their projects (default `.`), and
`--flutter-library` the Flutter component library (default the project).

It is idempotent: an existing file is `kept`, an existing config is read
instead of regenerated, and the starter tokens and contract are skipped when
the directories already hold any. `--force` overwrites everything it writes.
It never deletes. JSON lists `files` (`{path, action: created|kept|overwritten}`)
and `next`, the steps left to do.

### `search <query> [--kind <kind>] [--limit <n>]`

Searches components, patterns, tokens, visual scenarios and screens and ranks
the matches. Every word of the query must match an entry. An exact id ranks
first, then an exact name, then matches in the id, the name, and finally the
text (purpose, variants, props, rules, descriptions, the components a pattern
uses). Ties keep the order component, pattern, token, scenario, screen, then
id.

| Option | Default | Effect |
|---|---|---|
| `--kind` | all | One of `component`, `pattern`, `token`, `scenario`, `screen`. |
| `--limit` | `20` | Maximum results. |

Screens come from the tables under **App screens by purpose** and **Website
screens** in [`screen-inventory.md`](screen-inventory.md): one per row whose
first cell names the screen in code.

```json
{ "command": "search", "ok": true, "exitCode": 0, "query": "button", "total": 17,
  "results": [{ "kind": "component", "id": "button", "name": "Button", "summary": "Starts one action…", "score": 1100 }] }
```

Finding nothing is not a failure: `results` is empty and the exit code is 0.

### `inspect <id>`

Prints everything about one entry. Use `kind:id` when an id names entries of
more than one kind (`pattern:recoverable-error`). An unknown id exits 3 with
`error`; an ambiguous one exits 3 and lists `candidates`.

```json
{ "command": "inspect", "ok": true, "exitCode": 0, "kind": "component", "id": "button", "detail": { … } }
```

`detail` by kind:

| Kind | Fields |
|---|---|
| `component` | The contract (`id`, `name`, `status`, `category` (null when unset), `contract`, `purpose`, `variants`, `sizes`, `states`, `props`, `escapeHatches`, `slots`, `keyboard`, `accessibility`, `examples`, `prohibited`, `exceptions`), `platforms` (status, `path`, `symbol`, `catalogue` per platform), `tokens` (every token the contract names, each `{path, values, resolved}` per theme), `visualScenarios`, and the `patterns` that use it. |
| `pattern` | `id`, `name`, `kind`, `contract`, `purpose`, `rules`, `components`, `copy`, `examples`. |
| `token` | `path`, `tier`, `type`, `description`, `files` (the sources defining it), `values` and `resolved` per theme (`shared`, `dark`, `light`), `usedBy` (components). |
| `scenario` | `id`, `component`, `description`, `platforms` (each with the implementing `symbol` and `catalogue` entry). |
| `screen` | `id`, `platform`, `group`, `route`, `scaffold`, `components`, `states`, `purpose`, `source`. |

### `generate`

Regenerates in order: the tokens (`build.mjs`: CSS, TypeScript and Dart), then
the registry (`registry.mjs`, which validates every contract first). It stops at
the first failure and marks the rest `skipped`. Commit the regenerated files.

### `check`

Runs every check and reports each one, even after a failure:

| Step | Script | Fails when |
|---|---|---|
| `tokens` | `build.mjs --check` | A token source is invalid, or a generated token file differs from what the sources produce. |
| `contracts` | `registry.mjs --check` | A contract is invalid, or `<contracts>/build/registry.json` is stale. |
| `usage` | `usage.mjs` | An escape-hatch prop is passed outside the component library without a listed exception. |

`generate` and `check` share one JSON shape:

```json
{ "command": "check", "ok": false, "exitCode": 1, "failed": ["tokens"],
  "steps": [{ "name": "tokens", "description": "…", "command": "node <kit>/tokens/scripts/build.mjs --check",
              "ok": false, "exitCode": 1, "output": "Generated tokens are stale. …" }] }
```

A skipped step has `"skipped": true` and `"exitCode": null`.

### `affected --base <sha> --head <sha>`

Lists what the change between two commits affects, from
`git diff --name-only --no-renames <base> <head>`. It reads the registry at both
commits, so adding or removing a component counts. Each changed file is
classified:

| `kind` | Path | Affects |
|---|---|---|
| `component-implementation` | A contract's `platforms.<platform>.path` | That component on that platform. |
| `component-contract` | `<contracts>/components/<id>.json` | That component on every platform. |
| `token-source` | `<tokens>/src/**` | Every component on every platform; the changed token paths are listed. |
| `kit-version` | `package.json`, when the kit's version changed | Every component on every platform. |
| `token-output` | `platforms.flutter.tokens`, `<tokens>/build/**` | Every component on that platform. |
| `ui` | Any other file under a platform's `uiPaths` | Every component on that platform, and the file is listed in `unmappedPaths`. |
| `other` | Everything else | Nothing. |

A file under a platform's `uiPaths` that no contract names is treated as
affecting the whole platform, so an unknown UI change never skips a capture.

```json
{ "command": "affected", "ok": true, "exitCode": 0, "base": "…", "head": "…",
  "files": [{ "path": "web/src/components/Button.astro", "kind": "component-implementation", "components": ["button"], "platforms": ["web"] }],
  "components": ["button"], "tokens": [], "platforms": ["web"],
  "scenarios": [{ "id": "button/primary", "component": "button", "platforms": ["web"] }],
  "unmappedPaths": [], "visualRequired": true, "reasons": ["a component implementation changed"] }
```

`visualRequired` is true whenever any platform is affected; capture those
platforms with `design visual --platforms`.

### `visual --out <dir> [--platforms flutter,web] [--build]`

Captures the visual scenarios into `<dir>/<platform>/` with a `manifest.json`
per platform:

- `flutter`: `<kit>/visual/capture/flutter.sh <project> <scenarios> <dir>`,
  which runs the scenarios test file (needs Flutter and the `design_capture`
  package, below).
- `web`: `node <kit>/visual/capture/web.mjs <dir>`, after the
  `platforms.web.build` command when `platforms.web.dist` is missing or
  `--build` is passed (needs Chromium; see
  [`visual-testing.md`](visual-testing.md)).

`--platforms` defaults to both. A capture that exits non-zero or writes no
manifest fails the command; the other platform still runs. The capture
scripts' output streams through. JSON adds `out`, `platforms` and `manifests`
to the `steps` / `failed` shape of `check`.

### `report --base <dir> --head <dir> --out <dir>`

Compares two capture sets with `compare.mjs`, then prints the Markdown summary
from `summary.mjs`. `--platforms`, `--pr`, `--base-sha`, `--head-sha` and
`--merge-sha` are passed through; give the SHAs so the report checks the
captures came from those commits. It exits 1 when the comparison fails or the
gate is `fail`; `pending-approval` exits 0, because approving a change is a
person's decision.

```json
{ "command": "report", "ok": true, "exitCode": 0, "gate": "pending-approval",
  "summary": { … }, "coverage": { … }, "artifactDigest": "…",
  "report": "<out>/report.json", "html": "<out>/index.html",
  "changed": [{ "id": "web/button/primary/phone-dark", "status": "changed", "changedPixels": 4, "error": null }],
  "markdown": "…" }
```

Open `index.html` to see the before, after and diff images.

### `portal --out <dir> [--base <path>] [--storybook <dir|none>] [--widgetbook <dir|none>]`

Builds the portal (see [`portal.md`](portal.md)) into `<dir>`. `--base` is the
path it is served under (`/my-repo/` on a GitHub Pages project site). The
catalogues default to `platforms.<p>.catalogue` when built; `none` leaves one
out.

### `setup [--with-deps]`

Installs the Chromium of the Playwright this kit pins, which the web capture
uses. `--with-deps` also installs its system packages (CI).

### `kit`

Prints the kit's directory and version (`dir`, `version` in JSON).

## Typical sequences

Before editing UI:

```bash
npx design search "empty state"
npx design inspect button
```

Before opening a pull request:

```bash
npx design generate
npx design check
npx design affected --base origin/main --head HEAD
npx design visual --out /tmp/head --platforms web
git worktree add /tmp/base-tree origin/main            # capture the base from its own checkout
(cd /tmp/base-tree && npm ci && npx design visual --out /tmp/base --platforms web)
npx design report --base /tmp/base --head /tmp/head --out /tmp/report
```

## Tests

The kit's tests (`pnpm test` in the kit) run with `node --test` from
`example/`, a small repository with a Flutter and a web component library. The
CLI tests build fixtures in temporary directories: a small design system for
`search` and `inspect`, stub scripts for `generate` and `check`, temporary git
repositories for `affected`, fake capture scripts for `visual`, and generated
PNG capture sets for `report`. `pnpm test:e2e` runs `init`, `generate`,
`check`, two web captures and `report` in a fresh project.
