// Validates every component and pattern contract and generates
// build/registry.json, the registry docs, tests and lint read.
//   node scripts/registry.mjs          write the registry
//   node scripts/registry.mjs --check  fail when the committed registry is stale
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import AjvModule from 'ajv';
import { flatten } from '../../tokens/scripts/validate.mjs';
import { loadConfig } from '../../cli/lib/config.mjs';

const Ajv = AjvModule.default ?? AjvModule;
/** This package: the schemas live here; the contracts live where the config says. */
const PACKAGE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const config = loadConfig();
export const ROOT = config.root;
const CONTRACTS = path.join(ROOT, config.contracts);
export const OUTPUT = path.join(ROOT, config.registry);
const HEADER = `GENERATED FILE. DO NOT EDIT. Change ${config.contracts} and run \`design generate\`.`;
const rel = (abs) => path.relative(ROOT, abs).split(path.sep).join('/');

async function readDir(dir) {
  if (!existsSync(dir)) return [];
  const names = (await readdir(dir)).filter((n) => n.endsWith('.json')).sort();
  return Promise.all(names.map(async (n) => {
    const abs = path.join(dir, n);
    return { file: rel(abs), data: JSON.parse(await readFile(abs, 'utf8')) };
  }));
}

export async function loadSources() {
  return {
    components: await readDir(path.join(CONTRACTS, 'components')),
    patterns: await readDir(path.join(CONTRACTS, 'patterns')),
  };
}

/** Every semantic and component token path; primitives are not referable. */
export async function tokenPaths() {
  const src = path.join(ROOT, config.tokenSources);
  const paths = new Set();
  for (const tier of ['semantic', 'component']) {
    if (!existsSync(path.join(src, tier))) continue;
    for (const n of (await readdir(path.join(src, tier))).filter((x) => x.endsWith('.json'))) {
      const doc = JSON.parse(await readFile(path.join(src, tier, n), 'utf8'));
      for (const token of flatten(doc, n)) paths.add(token.path);
    }
  }
  return paths;
}

const schema = (name) => JSON.parse(readFileSync(path.join(PACKAGE, 'schema', name), 'utf8'));

/** The component schema, narrowed to the platforms design.config.json names. */
export function componentSchema(platforms = config.platformNames) {
  const s = schema('component.schema.json');
  const p = s.properties.platforms;
  p.required = platforms;
  p.properties = Object.fromEntries(platforms.map((name) => [name, p.properties[name]]));
  s.properties.visualScenarios.items.properties.platforms.items.enum = platforms;
  return s;
}

const ajv = new Ajv({ allErrors: true, strict: true });
const checkComponent = ajv.compile(componentSchema());
const checkPattern = ajv.compile(schema('pattern.schema.json'));
const schemaErrors = (file, check) =>
  (check.errors ?? []).map((e) => `${file}: ${e.instancePath || '/'} ${e.message}${e.params?.missingProperty ? ` (${e.params.missingProperty})` : ''}`);

function tokenRefs(contract) {
  const refs = [...contract.tokens];
  for (const variant of contract.variants) {
    for (const value of Object.values(variant.tokens)) refs.push(...[value].flat());
  }
  return refs;
}

/** Every problem in the contracts, as messages that name the file. */
export function validate(sources, { tokens, exists, read }) {
  const errors = [];
  const ids = new Set();
  for (const { file, data } of sources.components) {
    if (!checkComponent(data)) { errors.push(...schemaErrors(file, checkComponent)); continue; }
    const stem = path.basename(file, '.json');
    if (data.id !== stem) errors.push(`${file}: id "${data.id}" does not match its file name "${stem}"`);
    if (ids.has(data.id)) errors.push(`${file}: duplicate id "${data.id}"`);
    ids.add(data.id);
    for (const ref of tokenRefs(data)) {
      if (!tokens.has(ref)) errors.push(`${file}: unknown token "${ref}"`);
    }
    const implemented = new Set();
    for (const [platform, impl] of Object.entries(data.platforms)) {
      if (impl.status !== 'implemented') continue;
      implemented.add(platform);
      if (!exists(impl.path)) { errors.push(`${file}: ${platform} path "${impl.path}" does not exist`); continue; }
      if (platform === 'flutter' && !new RegExp(`^class ${impl.symbol} extends`, 'm').test(read(impl.path))) {
        errors.push(`${file}: ${impl.path} declares no class "${impl.symbol}"`);
      }
    }
    const props = new Set(data.props.map((p) => p.name));
    for (const exception of data.exceptions) {
      if (!exists(exception.path)) errors.push(`${file}: exception "${exception.id}" path "${exception.path}" does not exist`);
      for (const prop of exception.props) {
        if (!props.has(prop)) errors.push(`${file}: exception "${exception.id}" names undeclared prop "${prop}"`);
      }
    }
    const scenarioIds = new Set();
    for (const scenario of data.visualScenarios) {
      if (!scenario.id.startsWith(`${data.id}/`)) errors.push(`${file}: scenario "${scenario.id}" must start with "${data.id}/"`);
      if (scenarioIds.has(scenario.id)) errors.push(`${file}: duplicate scenario "${scenario.id}"`);
      scenarioIds.add(scenario.id);
      for (const platform of scenario.platforms) {
        if (!implemented.has(platform)) errors.push(`${file}: scenario "${scenario.id}" lists ${platform}, which has no implementation`);
      }
    }
    for (const id of data.tileScenarios ?? []) {
      if (!scenarioIds.has(id)) errors.push(`${file}: tileScenarios names undeclared visual scenario "${id}"`);
    }
  }
  for (const { file, data } of sources.patterns) {
    if (!checkPattern(data)) { errors.push(...schemaErrors(file, checkPattern)); continue; }
    const stem = path.basename(file, '.json');
    if (data.id !== stem) errors.push(`${file}: id "${data.id}" does not match its file name "${stem}"`);
    for (const id of data.components) {
      if (!ids.has(id)) errors.push(`${file}: names component "${id}", which has no contract`);
    }
    for (const example of data.examples) {
      if (!exists(example.path)) errors.push(`${file}: example path "${example.path}" does not exist`);
    }
  }
  return errors;
}

export async function generate() {
  const sources = await loadSources();
  const errors = validate(sources, {
    tokens: await tokenPaths(),
    exists: (p) => existsSync(path.join(ROOT, p)),
    read: (p) => readFileSync(path.join(ROOT, p), 'utf8'),
  });
  if (errors.length) throw new Error(`Invalid contracts:\n${errors.join('\n')}`);
  const hash = createHash('sha256');
  for (const s of [...sources.components, ...sources.patterns]) hash.update(s.file).update(JSON.stringify(s.data));
  const registry = {
    generated: HEADER,
    sourceHash: hash.digest('hex'),
    components: sources.components.map(({ file, data }) => ({
      id: data.id,
      name: data.name,
      status: data.status,
      ...(data.category ? { category: data.category } : {}),
      contract: file,
      variants: data.variants.map((v) => v.id),
      sizes: data.sizes.map((s) => s.id),
      props: data.props.map((p) => p.name),
      escapeHatches: data.props.filter((p) => p.escapeHatch).map((p) => p.name),
      platforms: data.platforms,
      visualScenarios: data.visualScenarios,
      exceptions: data.exceptions.map(({ id, path: p, props }) => ({ id, path: p, props })),
    })),
    patterns: sources.patterns.map(({ file, data }) => ({
      id: data.id, name: data.name, kind: data.kind, contract: file, components: data.components,
    })),
  };
  return { registry, text: `${JSON.stringify(registry, null, 2)}\n` };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { text } = await generate();
  if (process.argv.includes('--check')) {
    const committed = existsSync(OUTPUT) ? readFileSync(OUTPUT, 'utf8') : '';
    if (committed !== text) {
      console.error(`${rel(OUTPUT)} is stale. Run \`design generate\` and commit.`);
      process.exit(1);
    }
    console.log(`${rel(OUTPUT)} is up to date.`);
  } else {
    await mkdir(path.dirname(OUTPUT), { recursive: true });
    await writeFile(OUTPUT, text);
    console.log(`Wrote ${rel(OUTPUT)}.`);
  }
}
