// The portal's data, loaded once per build. The catalogue build directories
// come from the build script (scripts/build.mjs) through the environment.
import { loadModel } from './model.mjs';

let model;

/**
 * The data model (see model.mjs, loadModel). Typed loosely: its shape comes
 * from the registry and contract JSON, which their schemas define.
 * @returns {any}
 */
export function site() {
  // The build script names the repository root: inside Astro's bundle,
  // import.meta.url no longer points at this file.
  model ??= loadModel({
    ...(process.env.PORTAL_ROOT ? { root: process.env.PORTAL_ROOT } : {}),
    storybookDir: process.env.PORTAL_STORYBOOK_DIR || null,
    widgetbookDir: process.env.PORTAL_WIDGETBOOK_DIR || null,
  });
  return model;
}

/** The path the portal is served under, without a trailing slash: `` at a domain's root, `/repo` on a GitHub Pages project site. */
export const BASE = (process.env.PORTAL_BASE ?? '').replace(/\/+$/, '');

/** A portal path under [BASE]: `/components/` → `/repo/components/`. Null stays null. */
export const href = (p) => (p == null ? p : `${BASE}${p}`);

/** Link to a repository path at the build's commit, or null without a `repository` in design.config.json. */
export function sourceUrl(path, commit = site().commit) {
  const { repository } = site();
  return repository ? `${repository}/blob/${commit ?? 'main'}/${path}` : null;
}

export const nav = [
  { href: '/', label: 'Overview' },
  { href: '/foundations/', label: 'Foundations' },
  { href: '/components/', label: 'Components' },
  { href: '/patterns/', label: 'Patterns' },
  { href: '/coverage/', label: 'Coverage' },
  { href: '/health/', label: 'Health' },
];
