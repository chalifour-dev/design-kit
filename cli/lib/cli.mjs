// The `design` command. `main(argv)` parses the arguments, runs one command
// and returns `{exitCode, stdout, stderr}`; bin/design.mjs prints them. Every
// command prints readable text by default and one JSON document with --json.
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { loadCatalog, resolve, search, KINDS } from './catalog.mjs';
import { affected, GitError } from './affected.mjs';
import { findRoot, kitDir, loadConfig } from './config.mjs';
import { runStep, runSteps } from './run.mjs';
import { init, kitVersion } from './init.mjs';

export const EXIT = {
  ok: 0,
  failed: 1, // a check, generator, capture or comparison failed
  usage: 2, // unknown command, bad or missing argument
  notFound: 3, // inspect: no entry, or an ambiguous id
  git: 4, // affected: git failed or a commit does not exist
};

/** The repository root: the nearest directory with design.config.json. */
export const defaultRoot = () => findRoot();

/** A script of this kit, by its path inside the kit. */
const kit = (file) => path.join(kitDir(), file);

const USAGE = `Usage: design [--json] [--root <dir>] <command> [options]

Commands:
  init [--platforms web,flutter] [--name <name>] [--web <dir>] [--flutter <dir>]
       [--flutter-library <dir>] [--tokens <dir>] [--contracts <dir>] [--branch <name>] [--force]
                                                 Scaffold design.config.json, starter tokens, a contract, rules, scenario stubs and workflows
  search <query> [--kind <kind>] [--limit <n>]   Rank components, patterns, tokens, scenarios and screens
  inspect <id>                                   Everything about one entry (kind:id disambiguates)
  generate                                       Regenerate the tokens, then the registry
  check                                          Validate tokens and contracts, check generated files and escape hatches
  affected --base <sha> --head <sha>             What a change affects, and whether it needs a visual capture
  visual --out <dir> [--platforms flutter,web] [--build]
                                                 Capture the visual scenarios
  report --base <dir> --head <dir> --out <dir> [--platforms ...] [--pr <n>]
         [--base-sha <sha>] [--head-sha <sha>] [--merge-sha <sha>]
                                                 Compare two capture sets and summarise the report
  portal --out <dir> [--base <path>] [--storybook <dir|none>] [--widgetbook <dir|none>]
                                                 Build the design-system portal
  setup [--with-deps]                            Install the Chromium the web capture uses
  kit                                            Print this kit's directory and version

Global options:
  --json         Print one JSON document instead of text
  --root <dir>   Repository root (default: the nearest directory with design.config.json)
  --help         Print this help

Exit codes: 0 success, 1 a step failed, 2 usage error, 3 not found, 4 git error.
See docs/cli.md in the design kit.`;

class UsageError extends Error {}

const COMMANDS = {
  init: {
    options: Object.fromEntries([['force', 'boolean'], ...['platforms', 'name', 'web', 'flutter', 'flutter-library', 'tokens', 'contracts', 'branch'].map((k) => [k, 'string'])].map(([k, type]) => [k, { type }])),
    positionals: 0,
    noConfig: true,
    run: runInit,
  },
  portal: { options: Object.fromEntries(['out', 'base', 'storybook', 'widgetbook'].map((k) => [k, { type: 'string' }])), positionals: 0, run: runPortal },
  setup: { options: { 'with-deps': { type: 'boolean' } }, positionals: 0, noConfig: true, run: runSetup },
  kit: { options: {}, positionals: 0, noConfig: true, run: runKit },
  search: { options: { kind: { type: 'string' }, limit: { type: 'string' } }, positionals: 1, run: runSearch },
  inspect: { options: {}, positionals: 1, run: runInspect },
  generate: { options: {}, positionals: 0, run: runGenerate },
  check: { options: {}, positionals: 0, run: runCheck },
  affected: { options: { base: { type: 'string' }, head: { type: 'string' } }, positionals: 0, run: runAffected },
  visual: { options: { out: { type: 'string' }, platforms: { type: 'string' }, build: { type: 'boolean' } }, positionals: 0, run: runVisual },
  report: {
    options: Object.fromEntries(['base', 'head', 'out', 'platforms', 'pr', 'base-sha', 'head-sha', 'merge-sha'].map((k) => [k, { type: 'string' }])),
    positionals: 0,
    run: runReport,
  },
};

const GLOBAL = { json: { type: 'boolean' }, root: { type: 'string' }, help: { type: 'boolean', short: 'h' } };

/** Runs the CLI. Never throws for user input; returns the exit code and output. */
export function main(argv) {
  const args = argv[0] === '--' ? argv.slice(1) : argv;
  const json = args.includes('--json');
  try {
    const name = args.find((a) => !a.startsWith('-') && !isOptionValue(args, a));
    if (args.includes('--help') || args.includes('-h') || (!name && args.length === 0)) {
      return { exitCode: name || args.length ? EXIT.ok : EXIT.usage, stdout: `${USAGE}\n`, stderr: '' };
    }
    if (!name) throw new UsageError('missing command');
    const command = COMMANDS[name];
    if (!command) throw new UsageError(`unknown command "${name}"`);
    const rest = args.filter((a, i) => i !== args.indexOf(name));
    let parsed;
    try {
      parsed = parseArgs({ args: rest, options: { ...GLOBAL, ...command.options }, allowPositionals: true, strict: true });
    } catch (e) {
      throw new UsageError(e.message);
    }
    const { values, positionals } = parsed;
    if (positionals.length !== command.positionals) {
      throw new UsageError(command.positionals ? `${name} takes ${command.positionals === 1 ? 'one argument' : `${command.positionals} arguments`}` : `${name} takes no arguments`);
    }
    // init writes the config, and setup and kit read none: they start in the current directory.
    const root = path.resolve(values.root ?? (command.noConfig ? process.cwd() : defaultRoot()));
    if (!existsSync(root)) throw new UsageError(`--root ${root} does not exist`);
    const result = command.run({ root, values, positionals, json });
    return {
      exitCode: result.exitCode,
      stdout: json ? `${JSON.stringify({ command: name, ok: result.exitCode === 0, exitCode: result.exitCode, ...result.data }, null, 2)}\n` : !result.error && result.text ? `${result.text}\n` : '',
      stderr: !json && result.error ? `design: ${result.text}\n` : '',
    };
  } catch (error) {
    const exitCode = error instanceof UsageError ? EXIT.usage : EXIT.failed;
    const message = error instanceof UsageError ? `${error.message}\nRun \`design --help\` for usage.` : error.message;
    return json
      ? { exitCode, stdout: `${JSON.stringify({ ok: false, exitCode, error: error.message }, null, 2)}\n`, stderr: '' }
      : { exitCode, stdout: '', stderr: `design: ${message}\n` };
  }
}

/** Whether [value] is the argument of a global option (`--root <dir>`). */
function isOptionValue(args, value) {
  const i = args.indexOf(value);
  return i > 0 && args[i - 1] === '--root';
}

const required = (values, keys) => {
  for (const k of keys) if (!values[k]) throw new UsageError(`--${k} is required`);
};

// ── search ─────────────────────────────────────────────────────────────────

function runSearch({ root, values, positionals }) {
  if (values.kind && !KINDS.includes(values.kind)) throw new UsageError(`--kind must be one of ${KINDS.join(', ')}`);
  const limit = values.limit === undefined ? 20 : Number(values.limit);
  if (!Number.isInteger(limit) || limit < 1) throw new UsageError('--limit must be a positive integer');
  const query = positionals[0];
  const all = search(loadCatalog(root), query, { kind: values.kind });
  const results = all.slice(0, limit);
  const lines = results.length
    ? results.map((r) => `${r.kind.padEnd(9)} ${r.id}${r.name !== r.id ? `  (${r.name})` : ''}${r.summary ? `\n          ${r.summary}` : ''}`)
    : [`No matches for "${query}".`];
  if (all.length > results.length) lines.push(`… ${all.length - results.length} more; raise --limit to see them.`);
  return { exitCode: EXIT.ok, text: lines.join('\n'), data: { query, total: all.length, results } };
}

// ── inspect ────────────────────────────────────────────────────────────────

function runInspect({ root, positionals }) {
  const ref = positionals[0];
  const { entry, candidates } = resolve(loadCatalog(root), ref);
  if (!entry) {
    const message = candidates.length ? `"${ref}" is ambiguous; use one of: ${candidates.join(', ')}` : `No component, pattern, token, scenario or screen "${ref}". Try \`design search ${ref}\`.`;
    return { exitCode: EXIT.notFound, error: true, text: message, data: { id: ref, candidates, error: message } };
  }
  return { exitCode: EXIT.ok, text: formatEntry(entry), data: { kind: entry.kind, id: entry.id, detail: entry.detail } };
}

const list = (title, items) => (items.length ? [``, `${title}:`, ...items.map((i) => `  - ${i}`)] : []);
const value = (v) => (typeof v === 'string' ? v : JSON.stringify(v));
const tokenLine = (t) => `${t.path}${t.resolved ? ` = ${Object.entries(t.resolved).map(([k, v]) => (k === 'shared' ? value(v) : `${k} ${value(v)}`)).join(', ')}` : ' (unknown token)'}`;

function formatEntry({ kind, detail: d }) {
  switch (kind) {
    case 'component':
      return [
        `${d.name} (component ${d.id}, ${d.category ? `${d.category}, ` : ''}${d.status})`,
        d.purpose,
        `Contract: ${d.contract}`,
        ...list('Platforms', Object.entries(d.platforms).map(([p, i]) => (i.status === 'implemented' ? `${p}: ${i.symbol} in ${i.path}; catalogue ${i.catalogue}` : `${p}: ${i.status}${i.note ? ` (${i.note})` : ''}`))),
        ...list('Variants', d.variants.map((v) => `${v.id}: ${v.use}`)),
        ...list('Sizes', d.sizes.map((s) => `${s.id}: ${s.use}`)),
        ...(d.states.length ? ['', `States: ${d.states.join(', ')}`] : []),
        ...list('Props', d.props.map((p) => `${p.name}${p.required ? '' : '?'}: ${p.type}${p.escapeHatch ? ' [escape hatch: component library only]' : ''} — ${p.description}`)),
        ...list('Slots', d.slots.map((s) => `${s.name}: ${s.description}`)),
        ...list('Keyboard', d.keyboard),
        ...(d.accessibility ? list(`Accessibility (role ${d.accessibility.role})`, d.accessibility.requirements) : []),
        ...list('Tokens', d.tokens.map(tokenLine)),
        ...list('Visual scenarios', d.visualScenarios.map((s) => `${s.id} [${s.platforms.join(', ')}]: ${s.description}`)),
        ...list('Examples', d.examples.map((e) => `${e.id}: ${e.description}${e.variant ? ` (${[e.variant, e.size].filter(Boolean).join(', ')})` : ''}`)),
        ...list('Prohibited', d.prohibited),
        ...list('Exceptions', d.exceptions.map((e) => `${e.id}: ${e.path} may pass ${e.props.join(', ')}${e.reason ? ` — ${e.reason}` : ''}`)),
        ...list('Patterns', d.patterns),
      ].join('\n');
    case 'pattern':
      return [
        `${d.name} (pattern ${d.id}, ${d.kind})`,
        d.purpose,
        `Contract: ${d.contract}`,
        ...list('Rules', d.rules),
        ...list('Components', d.components),
        ...list('Copy', d.copy),
        ...list('Examples', d.examples.map((e) => `${e.path}: ${e.description}`)),
      ].join('\n');
    case 'token':
      return [
        `${d.path} (${d.tier} ${d.type} token)`,
        ...(d.description ? [d.description] : []),
        ...list('Value', Object.entries(d.values).map(([k, v]) => `${k}: ${value(v)}${value(d.resolved[k]) !== value(v) ? ` → ${value(d.resolved[k])}` : ''}`)),
        ...list('Defined in', d.files),
        ...list('Used by', d.usedBy),
      ].join('\n');
    case 'scenario':
      return [
        `${d.id} (visual scenario of ${d.component})`,
        d.description,
        ...list('Rendered on', d.platforms.map((p) => `${p.platform}: ${p.symbol}, catalogue ${p.catalogue}`)),
      ].join('\n');
    default:
      return [
        `${d.id} (${d.platform} screen, ${d.group})`,
        ...(d.route ? [`Route: ${d.route}`] : []),
        ...(d.scaffold ? [`Scaffold: ${d.scaffold}`] : []),
        ...(d.purpose ? [`Purpose: ${d.purpose}`] : []),
        ...(d.states ? [`States: ${d.states}`] : []),
        ...list('Components', d.components),
        '',
        `Source: ${d.source}`,
      ].join('\n');
  }
}

// ── generate and check ─────────────────────────────────────────────────────

export const generateSteps = () => [
  { name: 'tokens', description: 'Generate the CSS, TypeScript and Dart tokens', command: ['node', kit('tokens/scripts/build.mjs')] },
  { name: 'registry', description: 'Validate the contracts and generate the registry', command: ['node', kit('contracts/scripts/registry.mjs')] },
];

export const checkSteps = () => [
  { name: 'tokens', description: 'Token sources are valid and the generated token files are current', command: ['node', kit('tokens/scripts/build.mjs'), '--check'] },
  { name: 'contracts', description: 'Contracts are valid and the generated registry is current', command: ['node', kit('contracts/scripts/registry.mjs'), '--check'] },
  { name: 'usage', description: 'No escape-hatch props outside the component library except listed exceptions', command: ['node', kit('contracts/scripts/usage.mjs')] },
];

const stepLines = (steps) => steps.map((s) => {
  const mark = s.skipped ? 'SKIP' : s.ok ? 'PASS' : 'FAIL';
  const body = !s.ok && s.output ? `\n${s.output.split('\n').map((l) => `       ${l}`).join('\n')}` : '';
  return `${mark}  ${s.name}: ${s.description}${body}`;
});

function stepsResult(steps) {
  const failed = steps.filter((s) => !s.ok).map((s) => s.name);
  const exitCode = failed.length ? EXIT.failed : EXIT.ok;
  const verdict = failed.length ? `${failed.length} of ${steps.length} failed: ${failed.join(', ')}` : `All ${steps.length} passed.`;
  return { exitCode, text: [...stepLines(steps), '', verdict].join('\n'), data: { steps, failed } };
}

function runGenerate({ root }) {
  return stepsResult(runSteps(generateSteps(), { root }, { stopOnFailure: true }));
}

function runCheck({ root }) {
  return stepsResult(runSteps(checkSteps(), { root }));
}

// ── affected ───────────────────────────────────────────────────────────────

function runAffected({ root, values }) {
  required(values, ['base', 'head']);
  let result;
  try {
    result = affected(root, values.base, values.head);
  } catch (e) {
    if (e instanceof GitError) return { exitCode: EXIT.git, error: true, text: e.message, data: { error: e.message } };
    throw e;
  }
  const r = result;
  const text = [
    `Changed files: ${r.files.length}`,
    `Platforms: ${r.platforms.join(', ') || 'none'}`,
    `Components: ${r.components.join(', ') || 'none'}`,
    `Tokens: ${r.tokens.length ? r.tokens.join(', ') : 'none'}`,
    `Scenarios: ${r.scenarios.length ? r.scenarios.map((s) => `${s.id} [${s.platforms.join(', ')}]`).join(', ') : 'none'}`,
    ...list('Unmapped UI files (treated as affecting the whole platform)', r.unmappedPaths),
    '',
    r.visualRequired ? `Visual capture required: yes (${r.reasons.join('; ')}). Run \`design visual --out <dir> --platforms ${r.platforms.join(',')}\`.` : 'Visual capture required: no.',
  ].join('\n');
  return { exitCode: EXIT.ok, text, data: r };
}

// ── visual ─────────────────────────────────────────────────────────────────

function platformList(root, value) {
  const PLATFORMS = loadConfig(root).platformNames;
  const list = (value ?? PLATFORMS.join(',')).split(',').map((p) => p.trim()).filter(Boolean);
  const bad = list.filter((p) => !PLATFORMS.includes(p));
  if (bad.length || !list.length) throw new UsageError(`--platforms takes a comma-separated list of ${PLATFORMS.join(', ')}`);
  return PLATFORMS.filter((p) => list.includes(p));
}

/** The commands that capture [platforms] into [out], from design.config.json. */
export function visualSteps(root, out, platforms, build) {
  const { platforms: config } = loadConfig(root);
  return platforms.flatMap((p) => (p === 'flutter'
    ? [{ name: 'flutter', description: 'Capture the Flutter scenarios', command: [kit('visual/capture/flutter.sh'), config.flutter.project, config.flutter.scenarios, out] }]
    : [
      ...(build || !existsSync(path.join(root, config.web.dist)) ? [{ name: 'web-build', description: 'Build the website', command: ['sh', '-c', config.web.build] }] : []),
      { name: 'web', description: 'Capture the website scenarios', command: ['node', kit('visual/capture/web.mjs'), out] },
    ]));
}

function runVisual({ root, values, json }) {
  required(values, ['out']);
  const platforms = platformList(root, values.platforms);
  const out = path.resolve(values.out);
  const steps = [];
  for (const step of visualSteps(root, out, platforms, values.build)) {
    // A web capture needs its build; skip it when the build failed.
    if (step.name === 'web' && steps.some((s) => s.name === 'web-build' && !s.ok)) {
      steps.push({ name: step.name, description: step.description, command: step.command.join(' '), ok: false, exitCode: null, skipped: true, output: '' });
      continue;
    }
    const result = runStep(step, { root, capture: false, quiet: json });
    if (result.ok && platforms.includes(step.name) && !existsSync(path.join(out, step.name, 'manifest.json'))) {
      Object.assign(result, { ok: false, output: `${step.name} capture wrote no ${step.name}/manifest.json` });
    }
    steps.push(result);
  }
  const res = stepsResult(steps);
  const manifests = platforms.filter((p) => existsSync(path.join(out, p, 'manifest.json'))).map((p) => path.join(out, p, 'manifest.json'));
  return { ...res, text: `${res.text}\nCaptures: ${out}`, data: { ...res.data, out, platforms, manifests } };
}

// ── report ─────────────────────────────────────────────────────────────────

function runReport({ root, values }) {
  required(values, ['base', 'head', 'out']);
  if (values.platforms) platformList(root, values.platforms);
  const pass = ['base', 'head', 'out', 'platforms', 'pr', 'base-sha', 'head-sha', 'merge-sha']
    .filter((k) => values[k] !== undefined)
    .flatMap((k) => [`--${k}`, ['base', 'head', 'out'].includes(k) ? path.resolve(values[k]) : values[k]]);
  const compare = runStep({ name: 'compare', description: 'Compare the base and head captures', command: ['node', kit('visual/scripts/compare.mjs'), ...pass] }, { root });
  const reportFile = path.join(path.resolve(values.out), 'report.json');
  if (!existsSync(reportFile)) {
    return { exitCode: EXIT.failed, text: `FAIL  compare: no report was written\n${compare.output}`, data: { compare, report: null } };
  }
  const report = JSON.parse(readFileSync(reportFile, 'utf8'));
  const summary = runStep({ name: 'summary', description: 'Summarise the report', command: ['node', kit('visual/scripts/summary.mjs'), reportFile] }, { root });
  const exitCode = compare.ok && report.gate !== 'fail' ? EXIT.ok : EXIT.failed;
  return {
    exitCode,
    text: `${summary.output}\n\nReport: ${reportFile}\nOpen ${path.join(path.resolve(values.out), 'index.html')} to review the images.`,
    data: {
      gate: report.gate,
      summary: report.summary,
      coverage: report.coverage,
      artifactDigest: report.artifactDigest,
      report: reportFile,
      html: path.join(path.resolve(values.out), 'index.html'),
      changed: report.scenarios.filter((s) => s.status !== 'unchanged').map((s) => ({ id: s.id, status: s.status, changedPixels: s.changedPixels ?? null, error: s.error ?? null })),
      markdown: summary.output,
    },
  };
}

// ── init ───────────────────────────────────────────────────────────────────

function runInit({ root, values }) {
  const platforms = values.platforms === undefined ? undefined : values.platforms.split(',').map((p) => p.trim()).filter(Boolean);
  if (platforms && !platforms.length) throw new UsageError('--platforms takes a comma-separated list of flutter, web');
  let result;
  try {
    result = init(root, {
      platforms,
      name: values.name,
      web: values.web,
      flutter: values.flutter,
      flutterLibrary: values['flutter-library'],
      tokens: values.tokens,
      contracts: values.contracts,
      branch: values.branch,
      force: values.force,
    });
  } catch (e) {
    throw new UsageError(e.message);
  }
  const width = Math.max(...result.files.map((f) => f.action.length));
  const text = [
    ...result.files.map((f) => `${f.action.padEnd(width)}  ${f.path}`),
    '',
    'Next:',
    ...result.next.map((n, i) => `  ${i + 1}. ${n}`),
  ].join('\n');
  return { exitCode: EXIT.ok, text, data: { root, files: result.files, next: result.next, config: result.config } };
}

// ── portal ─────────────────────────────────────────────────────────────────

function runPortal({ root, values, json }) {
  required(values, ['out']);
  const pass = ['out', 'base', 'storybook', 'widgetbook']
    .filter((k) => values[k] !== undefined)
    .flatMap((k) => [`--${k}`, k === 'out' || (['storybook', 'widgetbook'].includes(k) && values[k] !== 'none') ? path.resolve(values[k]) : values[k]]);
  const step = runStep(
    { name: 'portal', description: 'Build the design-system portal', command: ['node', kit('portal/scripts/build.mjs'), ...pass] },
    { root, capture: false, quiet: json, env: { ...process.env, DESIGN_ROOT: root } },
  );
  const res = stepsResult([step]);
  return { ...res, text: `${res.text}\nPortal: ${path.resolve(values.out)}`, data: { ...res.data, out: path.resolve(values.out) } };
}

// ── setup and kit ──────────────────────────────────────────────────────────

/** The CLI of the Playwright this kit pins, so the browser matches the capture's. */
const playwrightCli = () => path.join(path.dirname(createRequire(kit('package.json')).resolve('playwright/package.json')), 'cli.js');

function runSetup({ root, values, json }) {
  const command = ['node', playwrightCli(), 'install', ...(values['with-deps'] ? ['--with-deps'] : []), 'chromium'];
  return stepsResult([runStep({ name: 'chromium', description: 'Install the Chromium the web capture uses', command }, { root, capture: false, quiet: json })]);
}

function runKit() {
  const dir = kitDir();
  const version = kitVersion();
  return { exitCode: EXIT.ok, text: `${dir}\n${version}`, data: { dir, version } };
}
