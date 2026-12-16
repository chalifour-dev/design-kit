# design-kit

A design system for a repository, with the procedures to keep it honest:
DTCG tokens generated into CSS, TypeScript and Dart; component and pattern
contracts in a searchable registry; the `design` CLI that agents and people
use to find, check and capture; pixel-exact screenshots and diffs of Flutter
and web scenarios on every pull request; and a generated portal.

Platforms: Flutter and the web.

## Install

The kit is installed from git; nothing is published to a registry.

```bash
npm install --save-dev github:chalifour-dev/design-kit#v0.2.0   # or pnpm add -D, yarn add -D
npx design init --platforms web,flutter --web apps/web --flutter apps/mobile
npx design generate
npx design check
```

`design init` writes, and never overwrites without `--force`:

| File | |
|---|---|
| `design.config.json` | Where everything lives. See [`docs/cli.md`](docs/cli.md#designconfigjson). |
| `design-system/tokens/src/**` | Starter tokens: a palette, dark and light themes, space, radius, motion, type. |
| `design-system/contracts/components/button.json` | An example contract, every platform `planned`. |
| `design-system/RULES.md` | The rules for UI work, for agents and people. |
| `.github/workflows/design-{gate,report,portal}.yml` | Callers of the reusable workflows. See [`docs/workflows.md`](docs/workflows.md). |
| `<web>/visual/screens.mjs`, `<flutter>/test/visual/visual_scenarios_test.dart` | Scenario stubs. |

For Flutter, add the capture package and import the generated tokens:

```yaml
dev_dependencies:
  design_capture:
    git:
      url: https://github.com/chalifour-dev/design-kit.git
      ref: v0.2.0
      path: flutter
```

For the web, link `<tokens>/build/css/tokens.css` and use its
`--ds-*` properties; the TypeScript tokens are beside it.

## Adopting it with an agent

`skills/integrate-design-kit/` is an agent skill that walks an agent
through adopting the kit in an existing app: surveying it, running
`design init`, fixing `design.config.json` to the app's layout, mapping the
app's current colours, spacing and type into tokens, writing contracts for
its existing components, wiring the specimen page and Flutter scenarios,
and the CI and portal. Copy it into the app's agent skills (for Claude Code,
`.claude/skills/integrate-design-kit/`) and ask the agent to integrate the
design kit. After the kit is installed it is also at
`node_modules/@chalifour-dev/design-kit/skills/`.

## Use

```bash
npx design search button               # find a component, pattern, token, scenario or screen
npx design inspect button              # its contract, tokens and scenarios
npx design generate                    # tokens and registry, after editing the sources
npx design check                       # stale outputs, invalid contracts, escape hatches
npx design affected --base origin/main --head HEAD
npx design setup                       # once: the Chromium the web capture uses
npx design visual --out /tmp/head --build
npx design report --base /tmp/base --head /tmp/head --out /tmp/report
npx design portal --out portal-dist
```

## Layout

| Path | |
|---|---|
| `cli/` | The `design` CLI and `design.config.json` loader. |
| `tokens/scripts/` | The token build (Style Dictionary) and validation. |
| `contracts/` | The contract schemas, the registry build and the escape-hatch scan. |
| `visual/capture/` | The web harness (Playwright, axe-core) and the Flutter runner script. |
| `visual/scripts/` | The comparison (pixelmatch), the pull request comment and the summary. |
| `flutter/` | `design_capture`, the Dart package the Flutter scenarios run on. |
| `portal/` | The portal (Astro). |
| `templates/init/` | What `design init` writes. |
| `templates/portal-hosting/` | An nginx image and Kubernetes manifests, for hosting the portal yourself. |
| `.github/workflows/` | `gate.yml`, `report.yml`, `portal.yml` (reusable) and the kit's own CI. |
| `skills/` | Agent skills for working with the kit: `integrate-design-kit`. |
| `example/` | A small repository using the kit; the tests run against it. |
| `docs/` | [`cli.md`](docs/cli.md), [`visual-testing.md`](docs/visual-testing.md), [`portal.md`](docs/portal.md), [`workflows.md`](docs/workflows.md). |

## Develop

```bash
pnpm install
node cli/bin/design.mjs setup
pnpm test              # CLI, tokens, contracts, visual, portal
pnpm test:e2e          # init, generate, check, capture twice and compare in a fresh project
DESIGN_ROOT=$PWD/example pnpm lint:portal
(cd flutter && flutter pub get && flutter analyze)
```

Release by tagging `vX.Y.Z` after bumping `version` in `package.json`; the
templates pin callers to `v<version>`.
