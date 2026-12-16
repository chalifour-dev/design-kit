# Web: specimen page, screens and capture

`design visual --platforms web` runs `platforms.web.build` (with `--build`,
or when `dist` is missing), serves `platforms.web.dist` on a loopback port
and captures with the Chromium the kit pins (`design setup` installs it).
The harness is `visual/capture/web.mjs` in the kit; its header comment is
the contract.

## What the built site must provide

- **Static files.** The server maps a URL to a file in `dist`: `/x/` is
  `dist/x/index.html`, anything else is the file at that path or a 404. No
  SPA fallback, no server rendering, no API.
- **`dist/index.html`.** The capture refuses to start without it.
- **The specimen page** at `platforms.web.specimens` (default `/design/`,
  so `dist/design/index.html`).
- **Every stylesheet and font from `dist`.** Requests to any other origin
  are aborted, and a blocked stylesheet or font fails the run. Replace
  Google Fonts or CDN links with self-hosted files (`@fontsource/<family>`
  packages, or the font files copied into the public directory).
- **No dependence on time or randomness** in what renders. The clock is
  fixed at 2026-01-01T12:00:00Z and every scenario renders twice and must
  match byte for byte. Seed or stub random ids, skeleton shimmer and
  relative dates.

## By framework

| Framework | Build to static | `dist` |
|---|---|---|
| Vite (React, Vue, Svelte, Solid) SPA | Already static. Add `design/index.html` as a second entry (`build.rollupOptions.input`) mounting a specimens component, or use the router with a prerender plugin. | `dist` |
| Astro | Static by default. Add `src/pages/design/index.astro`. | `dist` |
| Next.js | `output: 'export'` in `next.config.*` for the build the capture uses; add `app/design/page.tsx` (or `pages/design.tsx` with `trailingSlash: true`). If the app needs a server, add a separate static build script for the capture (`next build` with an env var that turns export on) and point `build`/`dist` at it. | `out` |
| SvelteKit | `@sveltejs/adapter-static` with `prerender = true` on the specimen route and the captured screens. | `build` |
| Nuxt | `nuxi generate`. | `.output/public` |
| Remix / React Router | `ssr: false` plus `prerender` for the captured routes (React Router 7), or a separate Vite build of the specimen entry. | `build/client` |
| Plain HTML / other | Whatever writes static HTML. | its output |

For a server-rendered app that cannot export, the smallest working shape is
a second Vite (or the framework's) build that renders only the specimen
page and the screens you capture, with the app's components and global
CSS. Put it next to the app, set `build` to its command and `dist` to its
output. Say so in the hand-over: what is captured is that build, not the
deployed app.

## The specimen page

One page with every web scenario of the registry, once per theme:

```html
<main>
  <section data-theme="dark" aria-label="Dark">
    <div data-scenario="button/primary"><!-- <Button variant="primary">Save</Button> --></div>
    <div data-scenario="button/secondary"><!-- <Button>Cancel</Button> --></div>
  </section>
  <section data-theme="light" aria-label="Light">
    <div data-scenario="button/primary">...</div>
    <div data-scenario="button/secondary">...</div>
  </section>
</main>
```

- One `[data-theme="<theme>"]` element per entry in `themes`, and inside it
  exactly one `[data-scenario="<id>"]` per registry scenario that lists
  `web`. The capture screenshots that element, so size it to its content
  (`display: inline-block` or `width: fit-content`, with a little padding)
  and give it the theme's canvas colour as background.
- Because the generated CSS defines each theme on `[data-theme="<name>"]`,
  each section shows its theme's tokens no matter the page's own theme. If
  the app's components read a different theme mechanism (a `.dark` class,
  a React theme context), apply that inside each section too.
- axe runs on each theme's section; violations fail the run. Real
  labels, sufficient contrast, unique ids per section (two sections render
  the same component, so generate ids with the theme in them).
- Name the page `Specimens` and keep it out of the app's navigation and
  sitemap; add `<meta name="robots" content="noindex">` if the site is
  public.
- Render the components with the app's real code. In a React app, the page
  is a React component that imports the real `Button`; don't copy markup.
- Contract `platforms.web.catalogue` points at an anchor on this page
  (`/design/#button`); give each component's group an `id`.

## Screens

`platforms.web.scenarios` exports whole pages to capture:

```js
export const screens = [
  { id: 'screen/home', path: '/' },
  { id: 'screen/settings', path: '/settings/' },
  { id: 'screen/pricing', path: '/pricing/', themes: ['light'] },
  {
    id: 'screen/faq',
    path: '/faq/',
    // Runs on its own page before the capture; throw when something is wrong.
    async interact(page) {
      const toggle = page.getByRole('button', { name: 'Shipping' });
      await toggle.click();
      if ((await toggle.getAttribute('aria-expanded')) !== 'true') throw new Error('disclosure did not open');
    },
  },
];
```

- Ids start with `screen/`. A state of a screen is its own id,
  `screen/<name>-<state>` (`screen/inbox-empty`).
- Each is captured full page on a 390×844 phone (2x, touch) and a
  1440×900 desktop, in every theme unless `themes` narrows it.
- **Screens get their theme from `prefers-color-scheme`** (dark or light),
  not from `data-theme`. If the app only switches theme with a toggle, make
  its initial theme follow `prefers-color-scheme` when no choice is stored,
  or narrow `themes` on screens that can't.
- Start with the home page and one screen built from the contracted
  components. Pages that need login or live data need a fixture-backed
  static route; leave them out of the first pull request and list them.

## Check it locally

```bash
npx design setup                              # once
npx design visual --platforms web --build --out /tmp/design-head
ls /tmp/design-head/web                       # one directory per scenario
```

Open `/tmp/design-head/web/button/primary/desktop-light.png` and one screen
in each theme. Look for the fallback font, a missing theme, a clipped
specimen, a blank page.
