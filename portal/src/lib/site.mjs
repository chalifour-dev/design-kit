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

/** What a component is listed under when its contract names no category. */
export const UNCATEGORIZED = 'Other';

/**
 * The registry's components grouped by their contract's `category`: groups
 * A to Z with the uncategorized last, components A to Z within each. Without
 * any category, one unnamed group (`label` null) holding every component.
 * @returns {{ label: string | null, id: string, components: any[] }[]}
 */
export function componentGroups(components = site().components) {
  const byName = (a, b) => a.name.localeCompare(b.name);
  if (!components.some((c) => c.contract.category)) return [{ label: null, id: 'all', components: [...components].sort(byName) }];
  const groups = new Map();
  for (const c of components) {
    const label = c.contract.category || UNCATEGORIZED;
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(c);
  }
  return [...groups.keys()]
    .sort((a, b) => (a === UNCATEGORIZED) - (b === UNCATEGORIZED) || a.localeCompare(b))
    .map((label) => ({ label, id: label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), components: groups.get(label).sort(byName) }));
}

const tilePlatforms = ['web', 'flutter'];

function tileRendering(scenario, platform) {
  const urls = Object.fromEntries(Object.entries(scenario.previews[platform].urls).map(([theme, url]) => [theme, href(url)]));
  return { platform, scenario: scenario.id, urls };
}

/**
 * Resolve configured tile scenarios in contract order, preferring Storybook
 * for each. Without a selection, keep the first embeddable scenario on the
 * preferred platform.
 * @returns {{ platform: string, scenario: string, urls: Record<string, string> }[]}
 */
export function tileRenderings(component) {
  if (component.contract.tileScenarios) {
    const byId = new Map(component.scenarios.map((scenario) => [scenario.id, scenario]));
    return component.contract.tileScenarios.flatMap((id) => {
      const scenario = byId.get(id);
      const platform = tilePlatforms.find((name) => scenario?.previews[name]?.state === 'embedded');
      return platform ? [tileRendering(scenario, platform)] : [];
    });
  }
  for (const platform of tilePlatforms) {
    const scenario = component.scenarios.find((entry) => entry.previews[platform]?.state === 'embedded');
    if (scenario) return [tileRendering(scenario, platform)];
  }
  return [];
}

export const nav = [
  { href: '/', label: 'Overview' },
  { href: '/foundations/', label: 'Foundations' },
  { href: '/components/', label: 'Components' },
  { href: '/patterns/', label: 'Patterns' },
  { href: '/coverage/', label: 'Coverage' },
  { href: '/health/', label: 'Health' },
];
