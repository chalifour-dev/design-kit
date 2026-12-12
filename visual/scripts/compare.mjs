#!/usr/bin/env node
// Compares a base and a head visual capture set and writes, per
// scenario, before.png, after.png and diff.png, plus report.json, its
// SHA-256 and a self-contained index.html.
//
//   node scripts/compare.mjs --base <dir> --head <dir> --out <dir>
//     [--pr <n>] [--base-sha <sha>] [--head-sha <sha>] [--merge-sha <sha>]
//     [--policy-digest <sha256>] [--platforms flutter,web] [--no-base true]
//
// A capture set is a directory of `<platform>/manifest.json` plus the PNGs it
// names, as written by capture/flutter.sh and capture/web.mjs (`design
// visual`). It fails closed: a missing manifest, a missing
// or altered image, a renderer that differs between base and head, or a head
// captured from the wrong commit is an error, and any error fails the run.
// A visual difference does not: it is reported for approval and exits 0.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';

export const REPORT_SCHEMA_VERSION = 1;

/** The order a reviewer reads statuses in: what needs them first. */
export const STATUS_ORDER = ['error', 'changed', 'added', 'removed', 'unchanged'];

export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** Serializes with sorted keys, so equal values always hash the same. */
export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

// ── Reading a capture set ────────────────────────────────────────────────

/**
 * Reads `<root>/<platform>/manifest.json`. Returns `{ manifest, entries }`
 * keyed by `<platform>/<id>/<surface>-<theme>`, or `{ error }`.
 */
export function readCapture(root, platform) {
  const file = join(root, platform, 'manifest.json');
  if (!existsSync(file)) return { error: `${platform} capture has no manifest (the capture failed or did not run)` };
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    return { error: `${platform} manifest is not JSON: ${e.message}` };
  }
  if (manifest.platform !== platform || !Array.isArray(manifest.scenarios)) {
    return { error: `${platform} manifest is malformed` };
  }
  const entries = new Map();
  for (const row of manifest.scenarios) {
    const key = row.path.replace(/\.png$/, '');
    if (entries.has(key)) return { error: `${platform} manifest lists ${key} twice` };
    entries.set(key, { ...row, key, file: join(root, row.path) });
  }
  return { manifest, entries };
}

/** Decodes a PNG to 8-bit RGBA, verifying it against the manifest hash. */
export function decode(entry) {
  if (!existsSync(entry.file)) throw new Error(`${entry.path} is missing`);
  const bytes = readFileSync(entry.file);
  const hash = sha256(bytes);
  if (entry.sha256 && hash !== entry.sha256) throw new Error(`${entry.path} does not match its manifest hash`);
  const png = PNG.sync.read(bytes);
  return { png, bytes, hash };
}

// ── Comparing two images ─────────────────────────────────────────────────

/** Copies [png] onto a transparent canvas of [width]×[height]. */
function pad(png, width, height) {
  if (png.width === width && png.height === height) return png;
  const out = new PNG({ width, height });
  out.data.fill(0);
  PNG.bitblt(png, out, 0, 0, png.width, png.height, 0, 0);
  return out;
}

/**
 * Compares two decoded images. Equal bytes or equal pixels are unchanged; a
 * different size is always a change. Any differing pixel counts (threshold 0,
 * anti-aliasing included): the pipeline renders deterministically, so there
 * is no noise to forgive.
 */
export function compareImages(before, after) {
  const width = Math.max(before.png.width, after.png.width);
  const height = Math.max(before.png.height, after.png.height);
  const totalPixels = width * height;
  const resized = before.png.width !== after.png.width || before.png.height !== after.png.height;
  if (!resized && before.hash === after.hash) return { changed: false, changedPixels: 0, totalPixels, resized };
  const a = pad(before.png, width, height);
  const b = pad(after.png, width, height);
  const diff = new PNG({ width, height });
  const changedPixels = pixelmatch(a.data, b.data, diff.data, width, height, { threshold: 0, includeAA: true, diffColorAlt: [0, 160, 255] });
  return { changed: resized || changedPixels > 0, changedPixels, totalPixels, resized, diff: PNG.sync.write(diff) };
}

// ── The report ───────────────────────────────────────────────────────────

const parse = (key) => {
  const [platform, ...rest] = key.split('/');
  const variant = rest.pop();
  const dash = variant.lastIndexOf('-');
  return { platform, scenario: rest.join('/'), surface: variant.slice(0, dash), theme: variant.slice(dash + 1) };
};

/**
 * Compares every scenario of [platforms] between [base] and [head], writing
 * images into [out]. Returns the report, without `artifactDigest`.
 */
export async function compare({ base, head, out, platforms, meta = {} }) {
  const scenarios = [];
  const issues = [];
  const renderers = {};

  for (const platform of platforms) {
    const h = readCapture(head, platform);
    // A base from before the repository adopted the kit has no captures:
    // every head scenario is new.
    const b = meta.noBase && !h.error
      ? { manifest: { renderer: h.manifest.renderer, sourceSha: meta.baseSha }, entries: new Map() }
      : readCapture(base, platform);
    if (b.error) issues.push(`base: ${b.error}`);
    if (h.error) issues.push(`head: ${h.error}`);
    if (b.error || h.error) continue;

    renderers[platform] = { base: b.manifest.renderer, head: h.manifest.renderer };
    if (canonicalJson(b.manifest.renderer) !== canonicalJson(h.manifest.renderer)) {
      issues.push(`${platform}: base and head rendered with different renderers, so their pixels are not comparable`);
    }
    if (meta.headSha && h.manifest.sourceSha !== meta.headSha) issues.push(`${platform}: head was captured from ${h.manifest.sourceSha}, not ${meta.headSha}`);
    if (meta.baseSha && b.manifest.sourceSha !== meta.baseSha) issues.push(`${platform}: base was captured from ${b.manifest.sourceSha}, not ${meta.baseSha}`);

    const keys = [...new Set([...b.entries.keys(), ...h.entries.keys()])].sort();
    for (const key of keys) {
      const row = { id: key, ...parse(key), status: 'unchanged', changedPixels: 0, totalPixels: 0, changedPercent: 0, beforeHash: null, afterHash: null, diffHash: null, before: null, after: null, diff: null };
      const dir = join(out, key);
      try {
        const before = b.entries.has(key) ? decode(b.entries.get(key)) : null;
        const after = h.entries.has(key) ? decode(h.entries.get(key)) : null;
        await mkdir(dir, { recursive: true });
        if (before) {
          row.beforeHash = before.hash;
          row.before = `${key}/before.png`;
          await writeFile(join(out, row.before), before.bytes);
        }
        if (after) {
          row.afterHash = after.hash;
          row.after = `${key}/after.png`;
          await writeFile(join(out, row.after), after.bytes);
        }
        if (before && after) {
          const result = compareImages(before, after);
          row.totalPixels = result.totalPixels;
          row.changedPixels = result.resized ? Math.max(result.changedPixels, 1) : result.changedPixels;
          if (result.resized) row.resized = { before: [before.png.width, before.png.height], after: [after.png.width, after.png.height] };
          row.status = result.changed ? 'changed' : 'unchanged';
          if (result.changed) {
            row.diff = `${key}/diff.png`;
            row.diffHash = sha256(result.diff);
            await writeFile(join(out, row.diff), result.diff);
          }
        } else if (after) {
          row.status = 'added';
          row.totalPixels = row.changedPixels = after.png.width * after.png.height;
        } else {
          row.status = 'removed';
          row.totalPixels = row.changedPixels = before.png.width * before.png.height;
        }
        row.changedPercent = row.totalPixels ? Math.round((row.changedPixels / row.totalPixels) * 1e6) / 1e4 : 0;
      } catch (error) {
        row.status = 'error';
        row.error = error.message;
      }
      scenarios.push(row);
    }
  }

  scenarios.sort((x, y) => STATUS_ORDER.indexOf(x.status) - STATUS_ORDER.indexOf(y.status) || x.id.localeCompare(y.id));
  const summary = Object.fromEntries(STATUS_ORDER.map((s) => [s, scenarios.filter((r) => r.status === s).length]));
  const complete = issues.length === 0;
  const gate = !complete || summary.error > 0 ? 'fail' : summary.changed + summary.added + summary.removed > 0 ? 'pending-approval' : 'pass';

  return {
    schemaVersion: REPORT_SCHEMA_VERSION,
    pr: meta.pr ?? null,
    baseSha: meta.baseSha ?? null,
    headSha: meta.headSha ?? null,
    mergeCandidateSha: meta.mergeSha ?? null,
    policyDigest: meta.policyDigest ?? null,
    rendererDigest: sha256(canonicalJson(Object.fromEntries(Object.entries(renderers).map(([p, r]) => [p, r.head])))),
    renderers,
    gate,
    summary,
    coverage: { platforms, complete, issues },
    // Contract lint results join the report with the PR gates.
    lint: null,
    scenarios,
  };
}

/** SHA-256 over every artifact file's path and hash, sorted. */
export async function artifactDigest(out) {
  const files = [];
  async function walk(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) await walk(path);
      else files.push(relative(out, path).split('\\').join('/'));
    }
  }
  await walk(out);
  files.sort();
  return sha256(files.map((f) => `${sha256(readFileSync(join(out, f)))}  ${f}\n`).join(''));
}

// ── HTML ─────────────────────────────────────────────────────────────────

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** A self-contained page: no network, no script beyond the swipe slider. */
export function renderHtml(report) {
  const verdict = { pass: 'No visual changes', 'pending-approval': 'Visual changes need approval', fail: 'Comparison failed' }[report.gate];
  const card = (r) => {
    const img = (src, alt) => (src ? `<img src="${esc(src)}" alt="${esc(alt)}" loading="lazy">` : `<p class="none">${esc(alt)}: none</p>`);
    const views = r.before && r.after
      ? `<div class="modes" role="radiogroup" aria-label="View">
          ${['side', 'swipe', 'overlay', 'diff'].map((m, i) => `<label><input type="radio" name="m-${esc(r.id)}" value="${m}"${i === 0 ? ' checked' : ''}>${m === 'side' ? 'Side by side' : m[0].toUpperCase() + m.slice(1)}</label>`).join('')}
        </div>
        <div class="view side">${img(r.before, 'Before')}${img(r.after, 'After')}</div>
        <div class="view swipe"><div class="stack">${img(r.before, 'Before')}<div class="top">${img(r.after, 'After')}</div></div><input type="range" min="0" max="100" value="50" aria-label="Swipe position"></div>
        <div class="view overlay"><div class="stack">${img(r.before, 'Before')}<div class="top half">${img(r.after, 'After')}</div></div></div>
        <div class="view diff">${img(r.diff, 'Difference')}</div>`
      : `<div class="view side shown">${img(r.before, 'Before')}${img(r.after, 'After')}</div>`;
    const detail = r.status === 'error'
      ? `<p class="error">${esc(r.error)}</p>`
      : `<p class="meta">${r.changedPixels.toLocaleString('en-US')} of ${r.totalPixels.toLocaleString('en-US')} pixels (${r.changedPercent}%)${r.resized ? ` · size ${r.resized.before.join('×')} → ${r.resized.after.join('×')}` : ''}</p>`;
    return `<article class="card ${r.status}" id="${esc(r.id)}">
      <header><h3>${esc(r.scenario)} <span>${esc(r.surface)} · ${esc(r.theme)}</span></h3><span class="status">${r.status}</span></header>
      ${detail}${r.status === 'unchanged' ? '' : views}
    </article>`;
  };
  const groups = STATUS_ORDER.filter((s) => report.summary[s] > 0).map((status) => {
    const rows = report.scenarios.filter((r) => r.status === status);
    const byPlatform = [...new Set(rows.map((r) => r.platform))].map((p) => `<h2 class="platform">${esc(p)}</h2>${rows.filter((r) => r.platform === p).map(card).join('')}`).join('');
    return status === 'unchanged'
      ? `<details><summary>${rows.length} unchanged</summary>${byPlatform}</details>`
      : `<section><h2>${rows.length} ${status}</h2>${byPlatform}</section>`;
  }).join('');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>Visual report${report.pr ? ` · #${esc(report.pr)}` : ''}</title>
<style>
  :root { color-scheme: light dark; font: 14px/1.4 system-ui, sans-serif; }
  body { margin: 0 auto; max-width: 1200px; padding: 24px; }
  dl { display: grid; grid-template-columns: max-content 1fr; gap: 4px 16px; font-size: 12px; }
  dd { margin: 0; font-family: ui-monospace, monospace; word-break: break-all; }
  .gate { font-size: 20px; font-weight: 600; } .gate.fail, .error { color: #c62828; }
  .issues li { color: #c62828; }
  .card { border: 1px solid #8884; border-radius: 8px; padding: 12px; margin: 12px 0; }
  .card header { display: flex; justify-content: space-between; align-items: baseline; }
  .card h3 { margin: 0; font-size: 15px; } .card h3 span, .meta { color: #888; font-weight: 400; font-size: 12px; }
  .status { font-size: 12px; text-transform: uppercase; letter-spacing: .05em; }
  .platform { font-size: 13px; text-transform: uppercase; color: #888; }
  .modes { display: flex; gap: 12px; margin: 8px 0; font-size: 12px; }
  .view { display: none; } .view.shown, .view img { max-width: 100%; }
  .card:has(input[value=side]:checked) .side, .card:has(input[value=swipe]:checked) .swipe,
  .card:has(input[value=overlay]:checked) .overlay, .card:has(input[value=diff]:checked) .diff { display: block; }
  .side { gap: 8px; } .card:has(input[value=side]:checked) .side, .side.shown { display: grid; grid-template-columns: 1fr 1fr; align-items: start; }
  .stack { position: relative; display: inline-block; } .stack img { display: block; }
  .stack .top { position: absolute; inset: 0; overflow: hidden; clip-path: inset(0 0 0 var(--at, 50%)); }
  .stack .top.half { clip-path: none; opacity: .5; }
  .card:has(input[value=swipe]:checked) .swipe { width: fit-content; max-width: 100%; }
  .swipe input { width: 100%; }
  .none { color: #888; font-style: italic; }
</style></head><body>
<h1>Visual report${report.pr ? ` · #${esc(report.pr)}` : ''}</h1>
<p class="gate ${report.gate}">${verdict}</p>
${report.coverage.issues.length ? `<ul class="issues">${report.coverage.issues.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>` : ''}
<dl>
  <dt>Base</dt><dd>${esc(report.baseSha ?? '–')}</dd><dt>Head</dt><dd>${esc(report.headSha ?? '–')}</dd>
  <dt>Merge candidate</dt><dd>${esc(report.mergeCandidateSha ?? '–')}</dd>
  <dt>Renderer</dt><dd>${esc(report.rendererDigest)}</dd><dt>Policy</dt><dd>${esc(report.policyDigest ?? '–')}</dd>
  <dt>Artifacts</dt><dd>${esc(report.artifactDigest ?? '–')}</dd>
  <dt>Scenarios</dt><dd>${STATUS_ORDER.map((s) => `${report.summary[s]} ${s}`).join(' · ')}</dd>
</dl>
${groups}
<script>
  for (const range of document.querySelectorAll('.swipe input[type=range]')) {
    const top = range.parentElement.querySelector('.top');
    range.addEventListener('input', () => top.style.setProperty('--at', range.value + '%'));
  }
</script>
</body></html>
`;
}

// ── Main ─────────────────────────────────────────────────────────────────

export function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 2) {
    if (!argv[i].startsWith('--') || argv[i + 1] === undefined) throw new Error(`bad argument ${argv[i]}`);
    args[argv[i].slice(2)] = argv[i + 1];
  }
  for (const required of ['base', 'head', 'out']) if (!args[required]) throw new Error(`--${required} is required`);
  return args;
}

/** Runs the whole comparison into [out]; returns the final report. */
export async function run(args) {
  const out = resolve(args.out);
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  const platforms = args.platforms
    ? args.platforms.split(',')
    : [...new Set([...platformsIn(args.base), ...platformsIn(args.head)])].sort();
  if (platforms.length === 0) throw new Error('neither capture set holds a platform manifest');
  const report = await compare({
    base: resolve(args.base),
    head: resolve(args.head),
    out,
    platforms,
    meta: { pr: args.pr, baseSha: args['base-sha'], headSha: args['head-sha'], mergeSha: args['merge-sha'], policyDigest: args['policy-digest'], noBase: args['no-base'] === 'true' },
  });
  // The digest covers every image; the page and report are written after it
  // and name it, and report.json's own hash goes beside it.
  report.artifactDigest = await artifactDigest(out);
  await writeFile(join(out, 'index.html'), renderHtml(report));
  const json = `${JSON.stringify(report, null, 2)}\n`;
  await writeFile(join(out, 'report.json'), json);
  await writeFile(join(out, 'report.json.sha256'), `${sha256(json)}  report.json\n`);
  return report;
}

/** The platforms of a capture set: its directories with a manifest. */
function platformsIn(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && existsSync(join(dir, e.name, 'manifest.json')))
    .map((e) => e.name);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const report = await run(parseArgs(process.argv.slice(2)));
    const s = report.summary;
    console.log(`${report.gate}: ${s.changed} changed, ${s.added} added, ${s.removed} removed, ${s.unchanged} unchanged, ${s.error} errors`);
    for (const issue of report.coverage.issues) console.log(`  ${issue}`);
    for (const r of report.scenarios.filter((x) => x.status === 'error')) console.log(`  ${r.id}: ${r.error}`);
    process.exit(report.gate === 'fail' ? 1 : 0);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
