# GitHub workflows

The kit ships three reusable workflows (`on: workflow_call`). `design init`
writes a small caller for each into `.github/workflows/`, pinned to the kit's
version; edit the callers, not the kit's files.

| Caller | Calls | Runs on | Does |
|---|---|---|---|
| `design-gate.yml` | `gate.yml` | `pull_request` | `design check`, decides whether the change needs screenshots, captures the base and head of each platform |
| `design-report.yml` | `report.yml` | `workflow_run` after "Design gate" | compares the captures, keeps the report, comments on the pull request, sets the `visual-report` status |
| `design-portal.yml` | `portal.yml` | push to the default branch, `pull_request` | builds the portal; deploys the default branch to GitHub Pages |

Everything else comes from `design.config.json`: the platforms, their
projects and build commands, the scenario files.

## Gate

Jobs: `classify`, `check`, `capture` (one per platform and side) and `gate`.
Make `design / gate` a required check: it fails when any other job failed or
was cancelled, so it is the one check that stays stable as platforms come and
go.

`classify` checks out the **base** commit, installs it, and runs that commit's
`design affected` against the head, so a pull request cannot change the code
that decides whether it is captured. It captures when `affected` says so, when
a policy file changed (workflows, `design.config.json`, scenario files, lint
configuration, `package.json`), or when classification fails. A base that
does not have the kit yet (the pull request that adopts it) captures the head
only.

Each capture checks out its own commit and runs that commit's harness:
Flutter (`subosito/flutter-action`, the version in `platforms.flutter.version`
or the `flutter-version` input, else the latest stable) or Chromium
(`design setup --with-deps`). Both sides run on the same runner image, so the
pixels are comparable.

| Input | Default | |
|---|---|---|
| `runs-on` | `ubuntu-latest` | Runner label for every job. |
| `node-version` | `22` | |
| `install` | detect | The install command. By default `pnpm install --frozen-lockfile`, `yarn install --immutable` or `npm ci`, from the lockfile. |
| `flutter-version` | config, else latest stable | |

## Report

`workflow_run` runs the caller from the **default branch**, never from the
pull request, so a pull request cannot change its own report. The job reads
the pull request's commits and artifacts as data and runs none of its code.

It downloads the gate's `visual-*-base`, `visual-*-head` and `lint-*`
artifacts, compares them with the default branch's kit, and keeps the report:

- **As an Actions artifact** (default): `design-report-<pr>`, kept 30 days.
  The comment lists each changed scenario and links the download; GitHub
  cannot show an artifact's images inline.
- **In an S3-compatible bucket**, when `s3-endpoint` is set: uploaded to
  `<bucket>/<pr>/<head sha>/` with SigV4 (`curl --aws-sigv4`), using the
  secrets `DESIGN_REPORTS_ACCESS_KEY` and `DESIGN_REPORTS_SECRET_KEY`. The
  comment then shows each change as before, after and diff thumbnails from
  `s3-public-url`, so the bucket must serve those objects publicly (by exact
  URL is enough). Add a lifecycle rule to delete old reports.

| Input | Default | |
|---|---|---|
| `runs-on`, `node-version`, `install` | as the gate | |
| `s3-endpoint` | empty | S3 API endpoint. Empty keeps the artifact. |
| `s3-bucket` | empty | |
| `s3-region` | `us-east-1` | The SigV4 region. |
| `s3-public-url` | empty | Where the bucket's objects are served from. |

The caller needs `actions: read`, `pull-requests: write` and
`statuses: write`. The comment is found by its `<!-- design-gate -->` marker
and edited in place. The `visual-report` status is failure when the
comparison failed closed or a change that needed a capture has none, success
otherwise: a visual change is approved by merging.

## Portal

Builds `design portal` under the Pages base path and uploads it as the
`design-portal` artifact on every run; with `deploy: true` it also publishes to
GitHub Pages (`actions/deploy-pages`). Turn Pages on with "GitHub Actions" as
the source. The caller needs `pages: write` and `id-token: write`.

| Input | Default | |
|---|---|---|
| `runs-on`, `node-version`, `install` | as the gate | |
| `catalogues` | empty | A command that builds Storybook and Widgetbook into the `platforms.<p>.catalogue` directories, run before the portal build. |
| `flutter-version` | empty | Set (or `stable`) to install Flutter before `catalogues`, for a Widgetbook build. |
| `deploy` | `false` | Publish to Pages. |

To host the portal yourself instead, see [`portal.md`](portal.md#hosting).

## A private kit

While `noahchalifour/design-kit` is private, a consumer needs two things:

1. **Access to the reusable workflows.** In the kit's settings, Actions,
   General, Access: "Accessible from repositories owned by the user". Only
   repositories of the same owner can then call them.
2. **A token to install the package.** `npm`/`pnpm` fetch
   `github:noahchalifour/design-kit#v0.1.0` over git, and
   `GITHUB_TOKEN` can read only the calling repository. Create a fine-grained
   token with read access to the kit's contents, save it in the consumer as
   the `DESIGN_KIT_TOKEN` secret, and keep `secrets: inherit` in the callers.
   The workflows then rewrite GitHub URLs to use it before installing. A
   Flutter capture fetches `design_capture` over git the same way.

A public kit needs neither.

## Upgrading

Bump the kit in `package.json` (`github:noahchalifour/design-kit#v0.2.0`),
the `@v0.1.0` in the three callers, and the `ref` of `design_capture` in
`pubspec.yaml`, in one pull request. `design affected` treats a kit version
change as affecting every platform, so that pull request captures everything
and the report shows what the new kit changes.
