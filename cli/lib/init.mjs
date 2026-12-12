// `design init`: scaffolds a design system in a repository. It writes
// design.config.json, starter tokens, an example contract, the rules, the
// visual scenario stubs and the workflows that call the kit's reusable ones.
//
// It never overwrites a file without `force`, and keeps an existing token or
// contract set whole: a repository that already has token sources gets none
// of the starter tokens. A second run with the same answers changes nothing.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIG_FILE, SUPPORTED_PLATFORMS } from './config.mjs';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TEMPLATES = path.join(KIT, 'templates', 'init');

/** This kit's version, from its package.json. */
export const kitVersion = () => JSON.parse(readFileSync(path.join(KIT, 'package.json'), 'utf8')).version;

/** `a/b` joined POSIX-style, with `.` and empty parts dropped. */
const join = (...parts) => parts.filter((p) => p && p !== '.').join('/').replace(/\/+/g, '/') || '.';
const dir = (p) => (p === '.' ? '' : `${p}/`);

/** The package manager the repository uses, from its lockfile. */
export function packageManager(root) {
  if (existsSync(path.join(root, 'pnpm-lock.yaml'))) return 'pnpm';
  if (existsSync(path.join(root, 'yarn.lock'))) return 'yarn';
  return 'npm';
}

function buildCommand(pm, project) {
  if (project === '.') return `${pm} run build`;
  if (pm === 'pnpm') return `pnpm --dir ${project} run build`;
  if (pm === 'yarn') return `yarn --cwd ${project} run build`;
  return `npm --prefix ${project} run build`;
}

/** The GitHub URL of the `origin` remote, or null. */
function repositoryUrl(root) {
  const r = spawnSync('git', ['-C', root, 'remote', 'get-url', 'origin'], { encoding: 'utf8' });
  const url = r.status === 0 ? r.stdout.trim() : '';
  const m = /github\.com[:/]([^/]+\/[^/]+?)(\.git)?$/.exec(url);
  return m ? `https://github.com/${m[1]}` : null;
}

/** The design.config.json `init` writes for [options]. */
export function initialConfig(root, { platforms, name, web = '.', flutter = '.', flutterLibrary, tokens = 'design-system/tokens', contracts = 'design-system/contracts' }) {
  const pm = packageManager(root);
  const library = flutterLibrary ?? flutter;
  const config = {
    name: name ?? path.basename(root),
    ...(repositoryUrl(root) ? { repository: repositoryUrl(root) } : {}),
    tokens,
    contracts,
    themes: ['dark', 'light'],
    cssPrefix: 'ds',
    platforms: {},
  };
  if (platforms.includes('flutter')) {
    config.platforms.flutter = {
      project: flutter,
      library,
      tokens: join(library, 'lib/src/theme/tokens.g.dart'),
      components: join(library, 'lib/src/components'),
      app: join(flutter, 'lib'),
      scenarios: join(flutter, 'test/visual/visual_scenarios_test.dart'),
      uiPaths: [...new Set([`${dir(library)}lib/`, `${dir(flutter)}lib/`])],
    };
  }
  if (platforms.includes('web')) {
    config.platforms.web = {
      project: web,
      build: buildCommand(pm, web),
      dist: join(web, 'dist'),
      specimens: '/design/',
      scenarios: join(web, 'visual/screens.mjs'),
      components: join(web, 'src/components'),
      pages: join(web, 'src/pages'),
      source: join(web, 'src'),
      uiPaths: [`${dir(web)}src/`],
    };
  }
  return config;
}

const hasJson = (abs) => existsSync(abs) && readdirSync(abs, { recursive: true }).some((f) => String(f).endsWith('.json'));

const listFiles = (abs) => readdirSync(abs, { recursive: true, withFileTypes: true })
  .filter((e) => e.isFile())
  .map((e) => path.relative(abs, path.join(e.parentPath, e.name)).split(path.sep).join('/'))
  .sort();

/**
 * Scaffolds the design system under [root]. Returns the files with what
 * happened to each (`created`, `overwritten`, `kept`) and the next steps.
 */
export function init(root, options) {
  const force = Boolean(options.force);
  const configFile = path.join(root, CONFIG_FILE);
  const existing = existsSync(configFile) && !force ? JSON.parse(readFileSync(configFile, 'utf8')) : null;
  const platforms = options.platforms ?? (existing ? Object.keys(existing.platforms ?? {}) : ['web']);
  for (const p of platforms) if (!SUPPORTED_PLATFORMS.includes(p)) throw new Error(`platform "${p}" is not supported; use ${SUPPORTED_PLATFORMS.join(' or ')}`);
  const config = existing ?? initialConfig(root, { ...options, platforms });
  const design = `${packageManager(root) === 'npm' ? 'npx' : packageManager(root)} design`;
  const ref = `v${kitVersion()}`;
  const files = [];

  const put = (rel, contents) => {
    const abs = path.join(root, rel);
    const exists = existsSync(abs);
    if (exists && !force) {
      files.push({ path: rel, action: 'kept' });
      return;
    }
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, contents);
    files.push({ path: rel, action: exists ? 'overwritten' : 'created' });
  };
  const template = (rel) => readFileSync(path.join(TEMPLATES, rel), 'utf8');

  put(CONFIG_FILE, `${JSON.stringify(config, null, 2)}\n`);

  // Starter tokens, unless the repository already has token sources.
  const tokenSrc = path.join(root, config.tokens, 'src');
  if (hasJson(tokenSrc) && !force) {
    files.push({ path: `${config.tokens}/src/`, action: 'kept' });
  } else {
    for (const f of listFiles(path.join(TEMPLATES, 'tokens'))) put(`${config.tokens}/src/${f}`, template(`tokens/${f}`));
  }

  // The example contract, unless the repository already has contracts. It
  // names only the configured platforms: the schema allows no others.
  const components = path.join(root, config.contracts, 'components');
  if (hasJson(components) && !force) {
    files.push({ path: `${config.contracts}/components/`, action: 'kept' });
  } else {
    const button = JSON.parse(template('contracts/components/button.json'));
    button.platforms = Object.fromEntries(Object.entries(button.platforms).filter(([p]) => p in config.platforms));
    put(`${config.contracts}/components/button.json`, `${JSON.stringify(button, null, 2)}\n`);
  }
  put(`${config.contracts}/patterns/README.md`, template('contracts/patterns/README.md'));

  const rulesDir = path.posix.dirname(config.tokens);
  const library = config.platforms.flutter?.library;
  put(join(rulesDir, 'RULES.md'), template('RULES.md')
    .replaceAll('{{design}}', design)
    .replaceAll('{{tokens}}', config.tokens)
    .replaceAll('{{contracts}}', config.contracts)
    .replaceAll('{{library}}', library ?? config.platforms.web?.components ?? ''));

  for (const name of ['design-gate.yml', 'design-report.yml', 'design-portal.yml']) {
    put(`.github/workflows/${name}`, template(`workflows/${name}`).replaceAll('{{ref}}', ref).replaceAll('{{branch}}', options.branch ?? 'main'));
  }

  if (config.platforms.web) put(config.platforms.web.scenarios, template('scenarios/screens.mjs'));
  if (config.platforms.flutter) put(config.platforms.flutter.scenarios, template('scenarios/visual_scenarios_test.dart'));

  const next = [
    `Add the kit as a dev dependency: ${packageManager(root) === 'npm' ? 'npm install --save-dev' : `${packageManager(root)} add -D`} github:noahchalifour/design-kit#${ref}`,
    `Run \`${design} generate\`, then \`${design} check\`, and commit the generated files.`,
    ...(config.platforms.web ? [
      `Web: serve a specimen page at ${config.platforms.web.specimens} with one [data-theme="<theme>"] block per theme, each holding one [data-scenario="<id>"] element per web scenario; serve fonts from the build.`,
      `Web: import ${config.tokens}/build/css/tokens.css in the site, and run \`${design} setup\` once to install Chromium.`,
    ] : []),
    ...(config.platforms.flutter ? [
      `Flutter: add design_capture to ${config.platforms.flutter.project}/pubspec.yaml dev_dependencies (git: url https://github.com/noahchalifour/design-kit.git, ref ${ref}, path flutter) and import ${config.platforms.flutter.tokens} in the theme.`,
    ] : []),
    'Make the `design / gate` check required on the default branch, and turn on GitHub Pages with "GitHub Actions" as the source for the portal.',
    'While the kit repository is private, save a token that can read it as the DESIGN_KIT_TOKEN secret (docs/workflows.md in the kit, "A private kit").',
  ];
  return { config, files, next };
}
