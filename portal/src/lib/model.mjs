// Assembles everything the portal renders from the repository's generated
// sources: the contract registry, each contract file it points at, the token
// stylesheet, and (when supplied) the two catalogue builds. Nothing here is
// hand-maintained content.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { foundations, parseTokenCss, resolveToken } from './tokens.mjs';
import { PLATFORMS as ALL_PLATFORMS, patternClaimsScenario, patternPreviewKey, patternPreviews, rendersScenario, storybookUrl, widgetbookUrl } from './previews.mjs';
import { findRoot, loadConfig } from '../../../cli/lib/config.mjs';

export const PACKAGE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
/**
 * The repository root: DESIGN_ROOT (set by `design portal`), else the nearest
 * directory with design.config.json above the working directory.
 */
export const ROOT = process.env.DESIGN_ROOT || process.env.PORTAL_ROOT || findRoot();

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

/** The commit the portal was built from: SOURCE_SHA, else `git rev-parse HEAD`, else null. */
export function sourceCommit(env = process.env, root = ROOT) {
  if (env.SOURCE_SHA) return env.SOURCE_SHA;
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
}

/**
 * What a catalogue build directory offers. `present` when the directory holds
 * the build's entry file; Storybook's `index.json` story ids and Widgetbook's
 * `scenarios.json` when they exist.
 */
export function inspectBuild(platform, dir) {
  if (!dir || !existsSync(dir)) return { present: false, dir: dir ?? null };
  if (platform === 'web') {
    if (!existsSync(path.join(dir, 'iframe.html'))) return { present: false, dir };
    const index = path.join(dir, 'index.json');
    const storyIds = existsSync(index) ? Object.keys(readJson(index).entries ?? {}) : null;
    return { present: true, dir, storyIds };
  }
  if (!existsSync(path.join(dir, 'index.html'))) return { present: false, dir };
  const mapFile = path.join(dir, 'scenarios.json');
  return { present: true, dir, map: existsSync(mapFile) ? readJson(mapFile) : null };
}

/** Public widget classes under the library's components (platforms.flutter.components), the denominator for Flutter registry coverage. */
export function discoverFlutterComponents(root = ROOT) {
  const flutter = loadConfig(root).platforms.flutter;
  if (!flutter) return [];
  const dir = path.join(root, flutter.components);
  return walk(dir, '.dart').flatMap((file) =>
    [...readFileSync(file, 'utf8').matchAll(/^class ([A-Z][A-Za-z0-9]*) extends (?:StatelessWidget|StatefulWidget)\b/gm)].map((m) => ({
      symbol: m[1],
      path: rel(root, file),
    })),
  ).sort((a, b) => a.symbol.localeCompare(b.symbol));
}

/** Component files (platforms.web.extensions) under platforms.web.components, the denominator for website registry coverage. */
export function discoverWebComponents(root = ROOT) {
  const web = loadConfig(root).platforms.web;
  if (!web) return [];
  const dir = path.join(root, web.components);
  return web.extensions.flatMap((ext) => walk(dir, ext))
    .map((file) => ({ symbol: path.basename(file, path.extname(file)), path: rel(root, file) }))
    .sort((a, b) => a.symbol.localeCompare(b.symbol));
}

/**
 * The app's routed screens: every `…Screen(` the router constructs
 * (platforms.flutter.router). Each has the file that defines it, the template
 * that file builds on (one of platforms.flutter.templates, or null), and the
 * `screen/*` visual scenarios that render it in platforms.flutter.scenarios.
 */
export function discoverFlutterScreens(root = ROOT) {
  const flutter = loadConfig(root).platforms.flutter;
  if (!flutter?.router) return [];
  const routerFile = path.join(root, flutter.router);
  if (!existsSync(routerFile)) return [];
  const router = stripComments(readFileSync(routerFile, 'utf8'));
  const symbols = [...new Set([...router.matchAll(/\b([A-Z]\w*Screen)\s*\(/g)].map((m) => m[1]))].sort();

  const defined = new Map();
  for (const file of walk(path.join(root, flutter.app), '.dart')) {
    for (const m of readFileSync(file, 'utf8').matchAll(/^class ([A-Z]\w*Screen) extends/gm)) defined.set(m[1], file);
  }
  const testFile = path.join(root, flutter.scenarios);
  const tests = existsSync(testFile) ? stripComments(readFileSync(testFile, 'utf8')) : '';
  const scenarios = [...tests.matchAll(/id: '(screen\/[^']+)'[\s\S]*?=>\s*(?:const\s+)?([A-Z]\w*)\(/g)];
  const templates = flutter.templates ?? [];
  const template = templates.length ? new RegExp(`(?<![\\w.])(${templates.join('|')})\\(`) : /$^/;

  return symbols.map((symbol) => {
    const file = defined.get(symbol);
    const source = file ? stripComments(readFileSync(file, 'utf8')) : '';
    return {
      screen: symbol,
      path: file ? rel(root, file) : null,
      template: source.match(template)?.[1] ?? null,
      scenarios: [...new Set(scenarios.filter((m) => m[2] === symbol).map((m) => m[1]))],
    };
  });
}

/**
 * The website's routed pages: every page under platforms.web.pages except the
 * catalogue (platforms.web.specimens). Each has the layout it builds on (an
 * import from a `layouts/` directory, else null) and the `screen/*` scenarios
 * platforms.web.scenarios captures at its route.
 */
export function discoverWebScreens(root = ROOT) {
  const web = loadConfig(root).platforms.web;
  if (!web) return [];
  const pages = path.join(root, web.pages);
  const captureFile = path.join(root, web.scenarios);
  const capture = existsSync(captureFile) ? readFileSync(captureFile, 'utf8') : '';
  const captured = [...capture.matchAll(/id: '(screen\/[^']+)',\s*path: '([^']+)'/g)];
  const catalogue = `${web.specimens.replace(/^\/+|\/+$/g, '')}/`;
  return web.extensions.flatMap((ext) => walk(pages, ext)).sort()
    .filter((file) => !rel(pages, file).startsWith(catalogue))
    .map((file) => {
      const route = pageRoute(rel(pages, file), web.extensions);
      const layout = readFileSync(file, 'utf8').match(/import\s+(\w+)\s+from\s+['"][./]*layouts\//);
      return { screen: route, path: rel(root, file), template: layout?.[1] ?? null, scenarios: captured.filter((m) => m[2] === route).map((m) => m[1]) };
    });
}

/** The route of a page file relative to the pages directory: `index.astro` → `/`, `about/index.astro` and `about.astro` → `/about/`. */
function pageRoute(page, extensions) {
  const ext = extensions.find((e) => page.endsWith(e)) ?? path.extname(page);
  const name = page.slice(0, -ext.length).replace(/(^|\/)index$/, '');
  return name ? `/${name}/` : '/';
}

/** Colour literals in Flutter UI code: `Color(0x…)`, `Color.fromARGB/fromRGBO(` and `Colors.*` other than `transparent`. */
const FLUTTER_VALUE = /(?<![\w.])Color\(0x[0-9A-Fa-f]+\)|(?<![\w.])Color\.from(?:ARGB|RGBO)\(|(?<![\w.])Colors\.(?!transparent\b)[a-z]\w*/g;
/** Colour literals in website source: hex colours and `rgb()`/`hsl()` functions. */
const WEB_VALUE = /(?<![\w&-])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])|\b(?:rgba?|hsla?)\(/g;

/**
 * Colour values written outside the generated tokens. Flutter: the app
 * (platforms.flutter.app) and the library's lib, without generated
 * `.g.dart`/`.freezed.dart` files and platforms.flutter.ignoreValues.
 * Website: component files (platforms.web.extensions), `.css` and `.ts` under platforms.web.source.
 */
export function discoverUnauthorizedValues(root = ROOT) {
  const { flutter: f, web: w } = loadConfig(root).platforms;
  const scan = (files, pattern) =>
    files.flatMap((file) =>
      stripComments(readFileSync(file, 'utf8'))
        .split('\n')
        .flatMap((line, i) => [...line.matchAll(pattern)].map((m) => ({ path: rel(root, file), line: i + 1, value: m[0] }))),
    );
  const flutter = (f ? [f.app, `${f.library}/lib`] : [])
    .flatMap((dir) => walk(path.join(root, dir), '.dart'))
    .filter((file) => !/\.(g|freezed)\.dart$/.test(file) && !(f.ignoreValues ?? []).some((p) => rel(root, file).startsWith(p)));
  const web = w ? [...new Set([...w.extensions, '.css', '.ts'])].flatMap((ext) => walk(path.join(root, w.source), ext)).sort() : [];
  return { flutter: scan(flutter, FLUTTER_VALUE), web: scan(web, WEB_VALUE) };
}

/** Blanks `//` line comments and HTML comments, keeping line numbers; leaves `://` in URLs alone. */
const stripComments = (source) => source.replace(/(?<![:\w])\/\/.*$/gm, '').replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, ''));

function walk(dir, ext) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).sort().flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return walk(full, ext);
    return full.endsWith(ext) ? [full] : [];
  });
}

const rel = (root, abs) => path.relative(root, abs).split(path.sep).join('/');

/** Design-system health (plan §15), computed from the registry and the repository. */
export function computeHealth({
  registry, discovered, builds, platforms: PLATFORMS = ALL_PLATFORMS,
  patternKeys = new Set(registry.patterns.map((pattern) => patternPreviewKey(pattern.id))),
}) {
  const components = registry.components;
  const ratio = (numerator, denominator) => ({ numerator, denominator, percent: denominator ? Math.round((numerator / denominator) * 1000) / 10 : null });

  const registryCoverage = {};
  for (const platform of PLATFORMS) {
    const symbols = new Set(discovered[platform].map((c) => c.symbol));
    const registered = components.filter((c) => c.platforms[platform]?.status === 'implemented' && symbols.has(c.platforms[platform].symbol));
    registryCoverage[platform] = { ...ratio(registered.length, symbols.size), unregistered: discovered[platform].filter((c) => !registered.some((r) => r.platforms[platform].symbol === c.symbol)) };
  }

  const scenarioCoverage = {};
  for (const platform of PLATFORMS) {
    const implemented = components.filter((c) => c.platforms[platform]?.status === 'implemented');
    const withScenario = implemented.filter((c) => c.visualScenarios.some((s) => s.platforms.includes(platform)));
    const scenarios = implemented.flatMap((c) => c.visualScenarios.filter((s) => s.platforms.includes(platform)));
    const rendered = scenarios.map((s) => rendersScenario(builds[platform], platform, s.id, patternKeys));
    scenarioCoverage[platform] = {
      components: ratio(withScenario.length, implemented.length),
      scenarios: scenarios.length,
      rendered: rendered.includes(null) ? null : ratio(rendered.filter(Boolean).length, scenarios.length),
    };
  }

  const singlePlatform = components.flatMap((c) =>
    c.visualScenarios
      .filter((s) => PLATFORMS.some((p) => c.platforms[p]?.status === 'implemented' && !s.platforms.includes(p)))
      .map((s) => ({ component: c.id, scenario: s.id, platforms: s.platforms, note: s.note ?? null })),
  );
  // A platform difference is documented when the contract says why: a `note`
  // on the scenario, or on the platform the component is not implemented on.
  const missingPlatforms = components.flatMap((c) =>
    PLATFORMS.filter((p) => c.platforms[p]?.status !== 'implemented').map((p) => ({ component: c.id, scenario: null, platforms: PLATFORMS.filter((q) => q !== p), note: c.platforms[p]?.note ?? null })),
  );
  const differences = [...missingPlatforms, ...singlePlatform];

  const screens = discovered.screens ?? { flutter: [], web: [] };
  const templateCoverage = {};
  const screenCoverage = {};
  for (const platform of PLATFORMS) {
    const list = screens[platform];
    templateCoverage[platform] = { ...ratio(list.filter((s) => s.template).length, list.length), offTemplate: list.filter((s) => !s.template) };
    screenCoverage[platform] = { ...ratio(list.filter((s) => s.scenarios.length).length, list.length), scenarios: list.reduce((n, s) => n + s.scenarios.length, 0), uncovered: list.filter((s) => !s.scenarios.length) };
  }

  const values = discovered.values ?? { flutter: [], web: [] };
  return {
    registryCoverage,
    scenarioCoverage,
    templateCoverage,
    screenCoverage,
    unauthorized: {
      values: Object.fromEntries(PLATFORMS.map((p) => [p, values[p]])),
      additions: Object.fromEntries(PLATFORMS.map((p) => [p, registryCoverage[p].unregistered])),
    },
    undocumentedDifferences: differences.filter((d) => !d.note),
    documentedDifferences: differences.filter((d) => d.note),
    exceptions: components.flatMap((c) => c.exceptions.map((e) => ({ component: c.id, ...e }))),
    notMeasured: [
      {
        metric: 'Unauthorized sizes and durations',
        reason: 'A number in UI code may be a layout constraint, a timeout or a design value, and no rule tells them apart. Colour literals are counted above; escape-hatch props outside the component library fail design check, so that count is zero on any green main.',
      },
    ],
  };
}

/** Loads every source and returns the portal's data model. */
export function loadModel({ root = ROOT, storybookDir = null, widgetbookDir = null, env = process.env } = {}) {
  const config = loadConfig(root);
  const PLATFORMS = config.platformNames;
  const registry = readJson(path.join(root, config.registry));
  const themes = config.themes;
  const tokens = parseTokenCss(readFileSync(path.join(root, config.tokenBuild, 'css/tokens.css'), 'utf8'), { themes, prefix: config.cssPrefix });
  const builds = { web: inspectBuild('web', storybookDir), flutter: inspectBuild('flutter', widgetbookDir) };
  const discovered = {
    flutter: discoverFlutterComponents(root),
    web: discoverWebComponents(root),
    screens: { flutter: discoverFlutterScreens(root), web: discoverWebScreens(root) },
    values: discoverUnauthorizedValues(root),
  };

  const patternKeys = new Set(registry.patterns.map((pattern) => patternPreviewKey(pattern.id)));
  const components = registry.components
    .map((entry) => {
      const contract = readJson(path.join(root, entry.contract));
      const scenarios = entry.visualScenarios.map((s) => ({
        ...s,
        previews: Object.fromEntries(
          PLATFORMS.map((platform) => {
            const build = builds[platform];
            const listed = s.platforms.includes(platform);
            const reserved = patternClaimsScenario(build, platform, s.id, patternKeys);
            const renders = rendersScenario(build, platform, s.id, patternKeys);
            const state = !listed ? 'not-in-scenario' : !build.present ? 'not-built' : renders === false ? 'missing' : 'embedded';
            const urls = Object.fromEntries(themes.map((theme) => [
              theme,
              !listed || reserved ? null : platform === 'web'
                ? storybookUrl(s.id, theme)
                : widgetbookUrl(s.id, theme, entry.platforms.flutter?.catalogue, build.map),
            ]));
            return [platform, { state, urls }];
          }),
        ),
      }));
      return {
        ...entry,
        contract: { path: entry.contract, ...contract },
        scenarios,
        tokenValues: (contract.tokens ?? []).map((t) => ({ path: t, values: resolveToken(tokens, t, { themes, prefix: config.cssPrefix }) })),
      };
    })
    .sort((a, b) => a.id.localeCompare(b.id));

  const patterns = registry.patterns
    .map((entry) => ({
      ...entry,
      contract: { path: entry.contract, ...readJson(path.join(root, entry.contract)) },
      previews: patternPreviews(entry.id, builds, PLATFORMS, themes),
    }))
    .sort((a, b) => a.id.localeCompare(b.id));

  return {
    commit: sourceCommit(env, root),
    name: config.name,
    themes,
    config: {
      tokens: config.tokens,
      contracts: config.contracts,
      tokenCss: `${config.tokenBuild}/css/tokens.css`,
      platforms: Object.fromEntries(PLATFORMS.map((p) => [p, config.platforms[p]])),
    },
    repository: config.repository ?? null,
    // The build script copies design.config.json's icon to this path.
    icon: config.icon ? `/brand-icon${path.extname(config.icon).toLowerCase()}` : null,
    registryHash: registry.sourceHash,
    builds: { web: { present: builds.web.present }, flutter: { present: builds.flutter.present } },
    foundations: foundations(tokens, { themes, prefix: config.cssPrefix }),
    components,
    patterns,
    health: computeHealth({ registry, discovered, builds, platforms: PLATFORMS, patternKeys }),
  };
}
