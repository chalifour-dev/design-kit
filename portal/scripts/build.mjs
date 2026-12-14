#!/usr/bin/env node
// Builds the portal into --out and copies the optional catalogue builds into
// <out>/storybook and <out>/widgetbook, so one origin serves all three.
//
//   design portal --out <dir> [--base <path>] [--storybook <dir>] [--widgetbook <dir>]
//
// --base is the path the site is served under: empty at a domain's root,
// `/<repo>` on a GitHub Pages project site.
// Without a flag, a catalogue build is taken from design.config.json when that
// exists (platforms.web.catalogue for Storybook, platforms.flutter.catalogue
// for Widgetbook); pass `--storybook none` to leave one out.
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { build } from 'astro';
import { findRoot, loadConfig } from '../../cli/lib/config.mjs';

const PACKAGE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// `design portal` names the repository; otherwise the caller's directory.
const CWD = process.env.INIT_CWD ?? process.cwd();
const ROOT = process.env.DESIGN_ROOT || findRoot(CWD);
const { platforms, icon } = loadConfig(ROOT);
if (icon && !existsSync(path.join(ROOT, icon))) throw new Error(`design.config.json "icon": ${icon} does not exist`);
const DEFAULTS = {
  storybook: platforms.web?.catalogue && path.join(ROOT, platforms.web.catalogue),
  widgetbook: platforms.flutter?.catalogue && path.join(ROOT, platforms.flutter.catalogue),
};

const { values } = parseArgs({
  allowPositionals: true,
  options: {
    storybook: { type: 'string' },
    widgetbook: { type: 'string' },
    out: { type: 'string', default: path.join(ROOT, 'portal-dist') },
    base: { type: 'string', default: '' },
  },
});

function catalogue(name) {
  const given = values[name];
  if (given === 'none') return null;
  if (given) {
    const dir = path.resolve(CWD, given);
    if (!existsSync(dir)) throw new Error(`--${name} ${given}: no such directory`);
    return dir;
  }
  return DEFAULTS[name] && existsSync(DEFAULTS[name]) ? DEFAULTS[name] : null;
}

const storybook = catalogue('storybook');
const widgetbook = catalogue('widgetbook');
const out = path.resolve(CWD, values.out);
const base = values.base.replace(/\/+$/, '').replace(/^(?!\/|$)/, '/');

process.env.PORTAL_ROOT = ROOT;
process.env.DESIGN_ROOT = ROOT;
process.env.PORTAL_BASE = base;
process.env.PORTAL_STORYBOOK_DIR = storybook ?? '';
process.env.PORTAL_WIDGETBOOK_DIR = widgetbook ?? '';

// Astro moves its prerendered files into outDir with rename(), which fails
// across filesystems (EXDEV) when --out is on another device, such as a tmpfs
// /tmp. So it always builds inside the package and the result is copied out.
// It stages prerendered files under the working directory's .astro, so the
// build runs from the package too.
mkdirSync(path.join(PACKAGE, '.astro'), { recursive: true });
const staging = mkdtempSync(path.join(PACKAGE, '.astro', 'build-'));
const cwd = process.cwd();
try {
  process.chdir(PACKAGE);
  await build({ root: PACKAGE, outDir: staging, logLevel: process.env.PORTAL_LOG ?? 'warn' });
  rmSync(out, { recursive: true, force: true });
  cpSync(staging, out, { recursive: true });
} finally {
  process.chdir(cwd);
  rmSync(staging, { recursive: true, force: true });
}

// The brand icon, at the path the pages name (model.mjs).
if (icon) cpSync(path.join(ROOT, icon), path.join(out, `brand-icon${path.extname(icon).toLowerCase()}`));

for (const [name, dir] of [['storybook', storybook], ['widgetbook', widgetbook]]) {
  if (dir) cpSync(dir, path.join(out, name), { recursive: true });
  if (dir && name === 'widgetbook') rebase(path.join(out, name, 'index.html'), `${base}/${name}/`);
  console.log(`${name}: ${dir ? `embedded from ${path.relative(ROOT, dir) || dir}` : 'not built'}`);
}
// A Flutter web build resolves its scripts and assets against `<base href>`,
// which `flutter build web` sets to `/` unless given `--base-href`. The portal
// serves it under <base>/widgetbook/, so the copy's base points there; this is
// the same substitution `--base-href <base>/widgetbook/` makes.
function rebase(file, href) {
  const html = readFileSync(file, 'utf8');
  const rebased = html.replace(/<base href="[^"]*">/, `<base href="${href}">`);
  if (rebased === html && !html.includes(`<base href="${href}">`)) throw new Error(`${file}: no <base href> to point at ${href}`);
  writeFileSync(file, rebased);
}

console.log(`portal: ${path.relative(ROOT, out)}`);
