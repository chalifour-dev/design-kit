// Reads design.config.json, the one file that says where a repository keeps
// its design system: the token and contract directories, the themes, and per
// platform (flutter, web) its code, catalogue and visual scenarios. Every
// script reads paths from here instead of naming them. Paths are relative to
// the repository root, with forward slashes.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const CONFIG_FILE = 'design.config.json';

/** The platforms the kit can capture, in the order every list uses. */
export const SUPPORTED_PLATFORMS = ['flutter', 'web'];

/** The custom-property prefix of the generated CSS, unless cssPrefix says otherwise: `--ds-color-ink`. */
export const DEFAULT_CSS_PREFIX = 'ds';

/** The npm package name of this kit: a change to its version in package.json affects every platform. */
export const KIT_PACKAGE = '@chalifour-dev/design-kit';

/** Optional platform fields and their defaults. */
const PLATFORM_DEFAULTS = {
  flutter: { templates: [], ignoreValues: [] },
  // The file types the portal counts as web components and pages.
  web: { extensions: ['.astro'] },
};

const REQUIRED = {
  flutter: ['project', 'library', 'tokens', 'components', 'app', 'scenarios', 'uiPaths'],
  web: ['project', 'build', 'dist', 'specimens', 'scenarios', 'components', 'pages', 'source', 'uiPaths'],
};

/** This kit's own directory (cli, contracts, tokens, visual). */
const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const findUp = (start) => {
  for (let dir = path.resolve(start); ; dir = path.dirname(dir)) {
    if (existsSync(path.join(dir, CONFIG_FILE))) return dir;
    if (path.dirname(dir) === dir) return null;
  }
};

/** The repository root: the nearest directory holding design.config.json above [cwd]. */
export function findRoot(cwd = process.cwd()) {
  const root = findUp(cwd);
  if (!root) throw new Error(`No ${CONFIG_FILE} above ${cwd}. Run the design tools inside a repository that has one.`);
  return root;
}

const cache = new Map();

/**
 * The validated config of the repository at [root], with `root`, `kit` (this
 * kit's directory relative to the root, or null outside it), `platformNames`
 * and the derived token and contract paths.
 */
export function loadConfig(root = findRoot()) {
  if (cache.has(root)) return cache.get(root);
  const file = path.join(root, CONFIG_FILE);
  if (!existsSync(file)) throw new Error(`${file} does not exist`);
  const raw = JSON.parse(readFileSync(file, 'utf8'));
  const errors = [];
  for (const key of ['tokens', 'contracts']) if (typeof raw[key] !== 'string') errors.push(`"${key}" must be a path`);
  if (!Array.isArray(raw.themes) || !raw.themes.length || !raw.themes.every((t) => /^[a-z]+$/.test(t))) errors.push('"themes" must list lowercase theme names');
  if (raw.emitPrimitives !== undefined && (!Array.isArray(raw.emitPrimitives) || !raw.emitPrimitives.every((p) => typeof p === 'string' && /^[a-z0-9-]+(\.[a-z0-9-]+)*$/.test(p)))) errors.push('"emitPrimitives" must list token path prefixes such as "color.accent"');
  if (raw.icon !== undefined && (typeof raw.icon !== 'string' || !/\.(svg|png|webp)$/i.test(raw.icon))) errors.push('"icon" must be the path of an .svg, .png or .webp image');
  if (raw.cssPrefix !== undefined && !/^[a-z][a-z0-9-]*$/.test(raw.cssPrefix)) errors.push('"cssPrefix" must be lowercase letters, digits and hyphens');
  const platforms = raw.platforms ?? {};
  const names = Object.keys(platforms);
  if (!names.length) errors.push('"platforms" must name at least one platform');
  for (const name of names) {
    if (!SUPPORTED_PLATFORMS.includes(name)) { errors.push(`platform "${name}" is not supported; use ${SUPPORTED_PLATFORMS.join(' or ')}`); continue; }
    for (const key of REQUIRED[name]) {
      const v = platforms[name][key];
      if (key === 'uiPaths' ? !Array.isArray(v) || !v.length : typeof v !== 'string') errors.push(`platforms.${name}.${key} is required`);
    }
  }
  if (errors.length) throw new Error(`${file}:\n  ${errors.join('\n  ')}`);

  const kit = path.relative(root, kitDir()).split(path.sep).join('/');
  const config = {
    ...raw,
    name: raw.name ?? path.basename(root),
    cssPrefix: raw.cssPrefix ?? DEFAULT_CSS_PREFIX,
    platforms: Object.fromEntries(names.map((n) => [n, { ...PLATFORM_DEFAULTS[n], ...platforms[n] }])),
    root,
    kit: kit.startsWith('..') || path.isAbsolute(kit) ? null : kit,
    platformNames: SUPPORTED_PLATFORMS.filter((p) => names.includes(p)),
    tokenSources: `${raw.tokens}/src`,
    tokenBuild: `${raw.tokens}/build`,
    registry: `${raw.contracts}/build/registry.json`,
  };
  cache.set(root, config);
  return config;
}

/** The kit's own directory, absolute: where its scripts live. DESIGN_KIT replaces it in tests. */
export const kitDir = () => process.env.DESIGN_KIT ?? KIT;
