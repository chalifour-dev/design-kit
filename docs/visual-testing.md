# Visual testing

The visual pipeline shows a reviewer what a change does to the screen. It
renders the same scenarios on the base and on the candidate, in the same
pinned environment, and compares the two sets of pixels: the Flutter capture,
the website capture, and the comparison and report.

A capture is a review aid. It is not approval: a reviewer approves a reported
difference, and no committed image stands in for that. It is also not native
verification: the Flutter capture runs in the headless test engine with
Roboto, not on a phone with the system font, and the website capture runs in
headless Chromium, not Safari or Firefox.

## Scenarios

A scenario is one rendered state with a stable id, rendered on one surface in
one theme:

| Kind | Id | Comes from | Surfaces |
|---|---|---|---|
| Component | the registry's visual scenario id, e.g. `button/primary` | Flutter: the specimen the scenarios file registers under that id, at its own size; web: the `data-scenario` specimen on the specimen page (`platforms.web.specimens`) | `specimen` |
| Screen | `screen/<name>`, e.g. `screen/settings` | Flutter: the real screen, pumped by the scenarios file with fakes; web: the built page | `phone` (390×844 @2x), `desktop` (1440×900 @1x; the desktop density in Flutter) |

On the website a component scenario is the registry id's `data-scenario`
specimen on the specimen page, captured on the `phone` and `desktop` viewports.

Every scenario renders in every theme (`themes` in `design.config.json`),
except a web page whose entry narrows `themes`. A registry scenario captures on every
platform listed in its `platforms`, under the same id, so the report can show
both platforms of one scenario side by side. Output paths carry the platform:
`flutter/button/primary/specimen-dark.png`, `web/button/primary/phone-dark.png`.

Add a screen or a state in the platform's scenarios file
(`platforms.<p>.scenarios` in `design.config.json`; `design init` writes a
stub), with deterministic data from a fake; a state is its own scenario,
`screen/<name>-<state>`. The portal's health page counts the routed screens
with a scenario.

## What makes a render deterministic

The harnesses live in the kit and read what to capture from
`design.config.json`. The Flutter one is the `design_capture` package (the
kit's `flutter/` directory), which the app dev-depends on from git:

```yaml
dev_dependencies:
  design_capture:
    git:
      url: https://github.com/chalifour-dev/design-kit.git
      ref: v0.2.1
      path: flutter
```

The app's scenarios file calls `runVisualCapture` with its theme, its
specimens and screens, and its accessibility exceptions. It pins everything a frame can
depend on:

- **Surface.** Logical size and device pixel ratio, text scale 1, locale
  `en-US`, platform brightness, and reduced motion (`disableAnimations`), so a
  transition jumps to its last frame.
- **Fonts.** The test engine draws text with no family in Ahem boxes. The
  harness loads Roboto from the pinned Flutter SDK, the Lucide and Material
  icon fonts from the bundle, and `VisualFonts` names Roboto on the Material
  text theme and the default text style. If the app's own text styles name
  no family, its scenarios file passes a `fonts` function that names Roboto
  on them too.
- **Frames.** It pumps until no frame is scheduled and fails after ten
  seconds rather than capture a frame that is still moving.
- **Repeat.** Each scenario renders twice from an empty tree. The two PNGs
  must be byte-identical; a difference means it reads a clock, a random
  source or a running animation, and the scenario fails.
- **Data.** Screens use fakes and fixed fixtures; no network, no real user
  data.

The website harness (`visual/capture/web.mjs`) pins the same things for a
browser. It captures each registry scenario from its `data-scenario`
specimen on the specimen page (`platforms.web.specimens`) and the pages the
scenarios module (`platforms.web.scenarios`) exports as `screens`:

- **Surface.** Viewport, device scale factor, touch and mobile emulation,
  `prefers-color-scheme`, `prefers-reduced-motion: reduce`, locale `en-US`
  and timezone `UTC`, in a fresh browser context per render.
- **Concurrency.** Four scenarios render at a time in one browser. Each still
  renders twice, and the two PNGs must be byte-identical.
- **Network.** It serves the built `dist/` on a loopback port and aborts
  every other request. A blocked stylesheet or font fails the scenario, so
  the site must serve its own font files (for example from `@fontsource`
  packages), not load them from a CDN.
- **Clock.** `page.clock` fixes `Date` at 2026-01-01T12:00:00Z.
- **Readiness.** It waits for every stylesheet, `document.fonts.ready`, every
  image decoded and two animation frames, never a fixed sleep, and turns off
  transitions, animations and the caret. A broken image fails the scenario.
- **Browser.** The exact `playwright` version pins the Chromium build.

Two runs in fresh processes on the same machine produce byte-identical files.
Pixels from different engines or operating systems differ, so base and
candidate always render on the same runner image and SDK.

## Accessibility

Each scenario also runs Flutter's guideline checks, separately from its
pixels: labelled tap targets and text contrast everywhere, and 48dp tap
targets on touch surfaces (the desktop density sizes its targets for a
pointer). A guideline failure fails the job; a reviewer cannot approve it
away.

### How text contrast is measured

The contrast check is `sampledTextContrastGuideline` (in `design_capture`):
Flutter's
`textContrastGuideline` measured on a render at four pixels per logical
pixel.

- **What is checked.** Every visible, enabled semantics node with a label or
  value; for each hit-testable `Text` or `EditableText` showing that string
  inside the node, the pixels in the text's paint bounds grown by 4dp.
- **The ratio.** The pixels split at their mean HSL lightness; the most
  frequent colour on each side is the text and its background, and their
  WCAG contrast ratio is the measurement. Opacity, overlays and the real
  background are in the pixels, so they count.
- **The threshold.** WCAG AA: 4.5:1, or 3:1 for text of 18px and up, or 14px
  and up in bold, with Flutter's 0.01 tolerance.
- **Why four pixels per logical pixel.** At one pixel a 12px regular stem has
  no fully covered pixel, so the most frequent dark colour is an antialiased
  edge whose value depends on the rasteriser and on where the glyph lands on
  the pixel grid. At four, every stem has solid pixels and the measurement is
  the colour the text is painted in, on every runner. Do not lower it.
Known failures can be listed as accessibility exceptions in the scenarios
file, each with its reason, and are skipped. Treat the list as debt to pay
down; never add an entry to land a new screen.

On the website, axe-core runs on each page (each theme's pane on the specimen page)
and any violation fails the run. A screen may also declare interactions that
must work (`interact(page)` in its `screens` entry, for example a disclosure
that must reveal its content and report `aria-expanded`). Interactions run on
their own page, so they never change the captured image.

## Running it

```bash
npx design visual --platforms flutter --out /tmp/visual      # writes /tmp/visual/flutter/
npx design setup                                             # once: the pinned Chromium
npx design visual --platforms web --build --out /tmp/visual  # builds the site, writes /tmp/visual/web/
```

The output is one PNG per scenario at
`<platform>/<scenario id>/<surface>-<theme>.png` and `<platform>/manifest.json`:
the source commit, the renderer (Flutter, Dart and OS; or Playwright,
Chromium, Node and OS), and per scenario its surface, theme, locale, path and
SHA-256. The comparison reads the
manifest to tell a removed scenario from one that failed to render.

Both harnesses exit non-zero if any scenario fails to render, renders
differently twice, or fails a check, so a broken build never yields a partial
set; the website harness also deletes what it wrote.

## Comparing two captures

`visual/scripts/compare.mjs` (`design report` runs it) reads a
base and a head capture set and writes, per scenario, `before.png`,
`after.png` and `diff.png` (changed pixels red, darker ones blue), plus
`report.json`, `report.json.sha256` and `index.html`.

```bash
npx design report --base /tmp/base --head /tmp/head --out /tmp/report \
  [--platforms flutter,web] [--pr 12] [--base-sha …] [--head-sha …] [--merge-sha …]
```

- **Status.** Each scenario is `unchanged`, `changed`, `added`, `removed` or
  `error`. Equal bytes are unchanged. Any differing pixel is a change: the
  comparison uses `pixelmatch` with threshold 0 and anti-aliasing counted,
  since the capture has no noise to forgive. A different size is always a
  change; the smaller image is padded with transparent pixels so the diff
  still shows where they overlap.
- **Fail closed.** A missing manifest, a missing image, an image whose
  SHA-256 is not the one its manifest records, renderers that differ between
  base and head, or a capture from another commit than `--base-sha` or
  `--head-sha` is an error. Any error sets `gate` to `fail` and exits 1.
  The one exception is `--no-base true`, which the report workflow passes
  when the base commit predates the kit: every head scenario is `added`.
- **A change is not a failure.** Changes, additions and removals set `gate`
  to `pending-approval` and exit 0. Approving them is a person's decision,
  not this tool's: the owner approves a change by merging the pull request.
- **Report.** `report.json` holds `pr`, `baseSha`, `headSha`,
  `mergeCandidateSha`, `policyDigest`, `rendererDigest` (SHA-256 of the head
  renderers), `gate`, `summary`, `coverage` (`complete` and the issues that
  made it incomplete), `lint` (always null; lint findings are in the pull
  request comment), `artifactDigest` (SHA-256
  over every image's path and hash) and `scenarios`: per scenario `id`,
  `status`, `changedPixels`, `totalPixels`, `changedPercent`, `beforeHash`,
  `afterHash`, `diffHash` and the image paths. Scenarios list errors first,
  then changes, additions, removals, and unchanged last.
  `report.json.sha256` is the report's own hash.
- **HTML.** `index.html` is self-contained and offline: the verdict, the
  commits and digests, then every scenario grouped by status and platform,
  changed first, each with side by side, swipe, overlay and diff views.
  Unchanged scenarios fold under a disclosure.

The report and its images are the immutable record of one comparison: a
later run writes a new one. In CI the comparison and its digests run from the
default branch's code (the report workflow, below), so a pull request cannot
alter the code that judges and signs its own report. `policyDigest` is the
kit's version.

## In CI

See [`workflows.md`](workflows.md). In short: the gate captures each affected
platform twice, for the pull request's base and its head, each with that
commit's own harness, on the same runner image, and uploads
`visual-<platform>-<side>`. It decides whether a capture is needed with the
base commit's `design affected`, plus the policy files (`POLICY` in
`visual/scripts/comment.mjs`: workflows, `design.config.json`, the scenario
files, lint configuration, `package.json`), so a pull request cannot talk its
way out of a capture.

The report workflow runs after every gate run, from the default branch. It
compares the captures, keeps the report (an Actions artifact, or a bucket),
updates one pull request comment and sets the `visual-report` status on the
head commit: failure when the comparison fails closed or a change that needs a
capture has none, success otherwise. A visual change is success: the owner
approves it by merging.

The comment shows every changed, added, removed and failed scenario. With the
report in a bucket, each is a before, after and diff row whose thumbnails link
to the full-size images, so the owner can review from the GitHub mobile app.
With the report as an artifact, GitHub cannot show its images inline, so the
comment lists the scenarios and links the download; open its `index.html`.
When the rows would pass GitHub's 65,536 character limit, the comment stops
and links the full report for the rest.

The harness writes no golden files; `--update-goldens` does not apply.
