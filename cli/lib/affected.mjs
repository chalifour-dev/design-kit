// Maps the files a change touches to the design-system components, tokens,
// visual scenarios and platforms it affects, and decides whether the change
// needs a visual capture. It fails safe: a file under a UI directory that no
// contract names affects every scenario of that platform.
import { spawnSync } from 'node:child_process';
import { flattenTokens } from './catalog.mjs';
import { KIT_PACKAGE, loadConfig } from './config.mjs';

export class GitError extends Error {}

function git(root, args) {
  const r = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.error) throw new GitError(`git: ${r.error.message}`);
  if (r.status !== 0) throw new GitError(`git ${args.join(' ')}: ${r.stderr.trim()}`);
  return r.stdout;
}

/** A file's content at a commit, or null when it does not exist there. */
function show(root, ref, file) {
  const r = spawnSync('git', ['-C', root, 'show', `${ref}:${file}`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return r.status === 0 ? r.stdout : null;
}

/** Every path `git diff --name-only` reports between two commits, sorted. */
export function changedFiles(root, base, head) {
  for (const ref of [base, head]) {
    const r = spawnSync('git', ['-C', root, 'rev-parse', '--verify', '--quiet', `${ref}^{commit}`], { encoding: 'utf8' });
    if (r.error) throw new GitError(`git: ${r.error.message}`);
    if (r.status !== 0) throw new GitError(`"${ref}" is not a commit in ${root}`);
  }
  return git(root, ['diff', '--name-only', '--no-renames', base, head]).split('\n').filter(Boolean).sort();
}

/** The registry's components at both commits, merged by id (head wins). */
function componentsAt(root, registry, base, head) {
  const byId = new Map();
  for (const ref of [base, head]) {
    const text = show(root, ref, registry);
    if (!text) continue;
    for (const c of JSON.parse(text).components) {
      const prev = byId.get(c.id);
      const paths = new Map([...(prev?.paths ?? []), ...platformPaths(c)].map((p) => [`${p.platform}\0${p.path}`, p]));
      byId.set(c.id, { ...c, paths: [...paths.values()] });
    }
  }
  return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
}

const platformPaths = (c) => Object.entries(c.platforms).filter(([, p]) => p.status === 'implemented').map(([platform, p]) => ({ platform, path: p.path }));

/** Token paths defined in a token source file at either commit. */
function tokensIn(root, base, head, file) {
  const paths = new Set();
  for (const ref of [base, head]) {
    const text = show(root, ref, file);
    if (!text) continue;
    try {
      for (const t of flattenTokens(JSON.parse(text))) paths.add(t.path);
    } catch {
      // An unparseable source is reported by `design check`; it still affects everything.
    }
  }
  return [...paths];
}

/** The kit's version spec in a package.json at a commit, or null. */
function kitSpec(root, ref, file) {
  const text = show(root, ref, file);
  if (!text) return null;
  try {
    const pkg = JSON.parse(text);
    return pkg.dependencies?.[KIT_PACKAGE] ?? pkg.devDependencies?.[KIT_PACKAGE] ?? null;
  } catch {
    return null;
  }
}

const under = (file, prefixes) => prefixes.some((p) => (p.endsWith('/') ? file.startsWith(p) : file === p));

/**
 * Classifies every changed file and aggregates the result. The output depends
 * only on the two commits, so the same inputs give the same answer.
 */
export function affected(root, base, head) {
  const files = changedFiles(root, base, head);
  const config = loadConfig(root);
  const PLATFORMS = config.platformNames;
  const TOKEN_SOURCES = config.tokenSources;
  // Directories whose files change what a platform renders. A file here that
  // no contract names counts as affecting the whole platform.
  const UI_PATHS = Object.fromEntries(PLATFORMS.map((p) => [p, config.platforms[p].uiPaths]));
  // Files generated from the tokens, per platform.
  const TOKEN_OUTPUTS = { flutter: [config.platforms.flutter?.tokens], web: [`${config.tokenBuild}/`] };
  // Inputs of the token generator: a change here can change every token.
  const TOKEN_GENERATOR = config.kit ? [`${config.kit}/tokens/scripts/`, `${config.kit}/tokens/package.json`] : [];
  const CONTRACT = new RegExp(`^${config.contracts.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/components/([a-z][a-z0-9-]*)\\.json$`);
  const components = componentsAt(root, config.registry, base, head);
  const hit = new Map(); // component id → Set of platforms
  const platforms = new Set();
  const tokens = new Set();
  const wholePlatform = new Set();
  const unmapped = [];
  const reasons = new Set();
  const affect = (id, ps) => {
    const set = hit.get(id) ?? new Set();
    for (const p of ps) { set.add(p); platforms.add(p); }
    hit.set(id, set);
  };

  const rows = files.map((file) => {
    const row = { path: file, kind: 'other', components: [], platforms: [] };
    const owners = components.flatMap((c) => c.paths.filter((p) => p.path === file).map((p) => ({ id: c.id, platform: p.platform })));
    const contract = CONTRACT.exec(file);
    if (owners.length) {
      row.kind = 'component-implementation';
      for (const o of owners) { affect(o.id, [o.platform]); row.components.push(o.id); row.platforms.push(o.platform); }
      reasons.add('a component implementation changed');
    } else if (contract) {
      row.kind = 'component-contract';
      affect(contract[1], PLATFORMS);
      row.components.push(contract[1]);
      row.platforms.push(...PLATFORMS);
      reasons.add('a component contract changed');
    } else if (file.startsWith(`${TOKEN_SOURCES}/`) || under(file, TOKEN_GENERATOR)) {
      row.kind = file.startsWith(`${TOKEN_SOURCES}/`) ? 'token-source' : 'token-generator';
      if (row.kind === 'token-source') for (const t of tokensIn(root, base, head, file)) tokens.add(t);
      for (const p of PLATFORMS) wholePlatform.add(p);
      row.platforms.push(...PLATFORMS);
      reasons.add('a token source or the token generator changed');
    } else if (file.endsWith('package.json') && kitSpec(root, base, file) !== kitSpec(root, head, file)) {
      // The kit installed from a package: a new version can change the token
      // generator and every capture harness.
      row.kind = 'kit-version';
      for (const p of PLATFORMS) wholePlatform.add(p);
      row.platforms.push(...PLATFORMS);
      reasons.add('the design kit version changed');
    } else if (PLATFORMS.some((p) => under(file, TOKEN_OUTPUTS[p]))) {
      row.kind = 'token-output';
      const ps = PLATFORMS.filter((p) => under(file, TOKEN_OUTPUTS[p]));
      for (const p of ps) wholePlatform.add(p);
      row.platforms.push(...ps);
      reasons.add('a generated token file changed');
    } else if (PLATFORMS.some((p) => under(file, UI_PATHS[p]))) {
      row.kind = 'ui';
      const ps = PLATFORMS.filter((p) => under(file, UI_PATHS[p]));
      for (const p of ps) wholePlatform.add(p);
      row.platforms.push(...ps);
      unmapped.push(file);
      reasons.add('a UI file that no contract names changed, so every scenario of its platform is affected');
    } else if (config.kit && file.startsWith(`${config.kit}/`)) {
      row.kind = 'design-system-tooling';
    }
    return row;
  });

  for (const p of wholePlatform) {
    platforms.add(p);
    for (const c of components) if (c.paths.some((x) => x.platform === p)) affect(c.id, [p]);
  }
  const scenarios = [];
  for (const c of components) {
    const ps = hit.get(c.id);
    if (!ps) continue;
    for (const s of c.visualScenarios) {
      const on = s.platforms.filter((p) => ps.has(p));
      if (on.length) scenarios.push({ id: s.id, component: c.id, platforms: on });
    }
  }
  const sortedPlatforms = PLATFORMS.filter((p) => platforms.has(p));
  return {
    base,
    head,
    files: rows,
    components: [...hit.keys()].sort(),
    tokens: [...tokens].sort(),
    scenarios: scenarios.sort((a, b) => a.id.localeCompare(b.id)),
    platforms: sortedPlatforms,
    unmappedPaths: unmapped,
    visualRequired: sortedPlatforms.length > 0,
    reasons: [...reasons].sort(),
  };
}
