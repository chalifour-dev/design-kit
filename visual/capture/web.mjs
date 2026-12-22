#!/usr/bin/env node
// Renders every website visual scenario to PNG for the visual pipeline: each
// registry scenario with `web` in its platforms, from its specimen on the
// catalogue page (platforms.web.specimens in design.config.json), and the
// screens the app lists (platforms.web.scenarios), on a 390×844 phone and a
// 1440×900 desktop viewport, with a manifest of SHA-256 hashes.
//
//   node capture/web.mjs <out-dir>        (or `design visual --platforms web`)
//
// Reads the built site (platforms.web.dist; build it first) and serves it on
// a loopback port. Every request leaving that origin is aborted, and a blocked
// stylesheet or font fails the run: the site must serve its own fonts, or the
// capture would show a fallback face. A scenario that fails to render, renders
// differently on a second identical run, or fails its axe or interaction
// checks fails the run, and nothing partial is kept.
//
// Conventions the site follows:
//   - the catalogue page shows each theme in an element with
//     `data-theme="<theme>"`, and inside it one element per scenario with
//     `data-scenario="<scenario id>"`;
//   - the scenarios module exports `screens`: [{ id: 'screen/…', path, themes?,
//     interact?(page) }], each captured as a full page.

import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';
import { loadConfig } from '../../cli/lib/config.mjs';

const require = createRequire(import.meta.url);
const config = loadConfig();
const web = config.platforms.web;
const dist = resolve(config.root, web.dist);
const registry = JSON.parse(readFileSync(join(config.root, config.registry), 'utf8'));

/** The fixed instant every page's clock reads. */
const clockTime = new Date('2026-01-01T12:00:00Z');

export const surfaces = [
  { name: 'phone', width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  { name: 'desktop', width: 1440, height: 900, deviceScaleFactor: 1, isMobile: false, hasTouch: false },
];

/** Renders in flight at once. Each has its own browser context. */
const concurrency = 4;

/** The site's own pages to capture, from its scenarios module. */
export const screens = existsSync(join(config.root, web.scenarios))
  ? (await import(pathToFileURL(join(config.root, web.scenarios)).href)).screens ?? []
  : [];

/** The registry's web scenarios, each a specimen on the catalogue page per theme. */
export function componentScenarios() {
  return registry.components
    .filter((c) => c.platforms.web.status === 'implemented')
    .flatMap((c) => c.visualScenarios.filter((s) => s.platforms.includes('web')).map((s) => s.id));
}

// ── Static server ────────────────────────────────────────────────────────

const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.json': 'application/json', '.ico': 'image/x-icon' };

function serve() {
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    let file = normalize(join(dist, decodeURIComponent(url.pathname)));
    if (!file.startsWith(dist)) return res.writeHead(403).end();
    if (url.pathname.endsWith('/')) file = join(file, 'index.html');
    if (!existsSync(file)) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' });
    createReadStream(file).pipe(res);
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server)));
}

// ── Rendering ────────────────────────────────────────────────────────────

/** Opens [path] in a fresh context pinned to [surface] and [theme]. */
async function open(browser, origin, surface, theme, path) {
  const context = await browser.newContext({
    viewport: { width: surface.width, height: surface.height },
    deviceScaleFactor: surface.deviceScaleFactor,
    isMobile: surface.isMobile,
    hasTouch: surface.hasTouch,
    colorScheme: ['dark', 'light'].includes(theme) ? theme : 'no-preference',
    reducedMotion: 'reduce',
    locale: 'en-US',
    timezoneId: 'UTC',
    serviceWorkers: 'block',
  });
  // Only the local server answers. A blocked stylesheet or font would render
  // a fallback face, so it fails the scenario instead.
  const blocked = [];
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    if (['stylesheet', 'font'].includes(route.request().resourceType())) blocked.push(url.href);
    return route.abort('blockedbyclient');
  });
  const page = await context.newPage();
  await page.clock.install({ time: clockTime });
  const response = await page.goto(origin + path, { waitUntil: 'load' });
  if (!response?.ok()) throw new Error(`${path} answered ${response?.status()}`);
  await ready(page);
  if (blocked.length) {
    await context.close();
    throw new Error(`${path} loads ${blocked.join(', ')} from the network; serve fonts and stylesheets from the build instead`);
  }
  return { context, page };
}

/**
 * Waits for explicit readiness, never a fixed sleep: every stylesheet and
 * font loaded, every image decoded, then two frames for layout to settle.
 */
async function ready(page) {
  await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; animation: none !important; caret-color: transparent !important; }' });
  await page.waitForFunction(() => [...document.querySelectorAll('link[rel=stylesheet]')].every((l) => l.sheet));
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].map((img) => img.decode().catch(() => {})));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
  const missing = await page.evaluate(() => [...document.images].filter((img) => !img.complete || img.naturalWidth === 0).map((img) => img.src));
  if (missing.length) throw new Error(`images failed to load: ${missing.join(', ')}`);
}

/** Runs axe-core on the page; any violation fails the scenario. */
async function audit(page, include) {
  await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
  const result = await page.evaluate(async (selector) => {
    const r = await window.axe.run(selector ? { include: [selector] } : document, { resultTypes: ['violations'] });
    return r.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  }, include);
  return result;
}

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** Captures one scenario twice in fresh contexts; the bytes must match. */
async function twice(capture) {
  const first = await capture();
  const second = await capture();
  if (sha256(first) !== sha256(second)) throw new Error('renders differently on a second identical run');
  return first;
}

/** Runs [tasks], at most [limit] at a time; resolves when all have finished. */
async function runAll(tasks, limit) {
  const queue = tasks.values();
  await Promise.all(Array.from({ length: limit }, async () => {
    for (const task of queue) await task();
  }));
}

// ── Main ─────────────────────────────────────────────────────────────────

async function main() {
  const out = process.argv[2];
  if (!out) throw new Error('usage: capture/web.mjs <out-dir>');
  if (!existsSync(join(dist, 'index.html'))) throw new Error(`${web.dist} is missing; build the site first (${web.build})`);
  const dir = resolve(out, 'web');
  await rm(dir, { recursive: true, force: true });
  try {
    await capture(dir, out);
  } catch (error) {
    await rm(dir, { recursive: true, force: true });
    throw error;
  }
}

async function capture(dir, out) {

  const server = await serve();
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  const rows = [];
  const failures = [];
  const tasks = [];

  async function record(id, surface, theme, run) {
    const path = `web/${id}/${surface.name}-${theme}.png`;
    try {
      const png = await run();
      await mkdir(dirname(join(out, path)), { recursive: true });
      await writeFile(join(out, path), png);
      rows.push({ id, platform: 'web', path, surface: { name: surface.name, width: surface.width, height: surface.height, devicePixelRatio: surface.deviceScaleFactor }, theme, locale: 'en-US', timezone: 'UTC', reducedMotion: true, sha256: sha256(png), bytes: png.length });
      console.log(`ok   ${id} · ${surface.name} · ${theme}`);
    } catch (error) {
      failures.push(`${id} · ${surface.name} · ${theme}: ${error.message}`);
      console.log(`FAIL ${id} · ${surface.name} · ${theme}: ${error.message}`);
    }
  }

  try {
    for (const surface of surfaces) {
      for (const theme of config.themes) {
        // Accessibility of the catalogue pane, once per surface and theme.
        tasks.push(async () => {
          let opened;
          try {
            opened = await open(browser, origin, surface, theme, web.specimens);
            const violations = await audit(opened.page, `[data-theme="${theme}"]`);
            if (violations.length) failures.push(`${web.specimens} ${theme} · ${surface.name}: axe ${violations.join('; ')}`);
          } catch (error) {
            failures.push(`${web.specimens} ${theme} · ${surface.name}: ${error.message}`);
          } finally {
            await opened?.context.close();
          }
        });

        for (const id of componentScenarios()) {
          tasks.push(() => record(id, surface, theme, () => twice(async () => {
            const { context, page } = await open(browser, origin, surface, theme, web.specimens);
            try {
              const specimen = page.locator(`[data-theme="${theme}"] [data-scenario="${id}"]`);
              if ((await specimen.count()) !== 1) throw new Error(`expected one specimen on ${web.specimens}, found ${await specimen.count()}`);
              return await specimen.screenshot({ animations: 'disabled', caret: 'hide' });
            } finally {
              await context.close();
            }
          })));
        }
      }

      for (const screen of screens) {
        for (const theme of screen.themes ?? config.themes) {
          tasks.push(async () => {
            let opened;
            try {
              opened = await open(browser, origin, surface, theme, screen.path);
              const violations = await audit(opened.page);
              if (violations.length) failures.push(`${screen.id} · ${surface.name}: axe ${violations.join('; ')}`);
              await screen.interact?.(opened.page);
            } catch (error) {
              failures.push(`${screen.id} · ${surface.name}: ${error.message}`);
            } finally {
              await opened?.context.close();
            }
            await record(screen.id, surface, theme, () => twice(async () => {
              const { context, page } = await open(browser, origin, surface, theme, screen.path);
              try {
                return await page.screenshot({ fullPage: true, animations: 'disabled', caret: 'hide' });
              } finally {
                await context.close();
              }
            }));
          });
        }
      }
    }
    await runAll(tasks, concurrency);
  } finally {
    await browser.close();
    server.close();
  }

  if (failures.length) {
    failures.sort();
    await rm(dir, { recursive: true, force: true });
    console.error(`\n${failures.length} failure(s):\n${failures.map((f) => `  ${f}`).join('\n')}`);
    process.exit(1);
  }

  rows.sort((a, b) => a.path.localeCompare(b.path));
  const manifest = {
    platform: 'web',
    renderer: {
      playwright: require('playwright/package.json').version,
      chromium: browser.version(),
      node: process.version,
      os: `${process.platform} ${process.arch}`,
    },
    sourceSha: process.env.VISUAL_SOURCE_SHA ?? gitHead(),
    scenarios: rows,
  };
  await writeFile(join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`\nCaptured ${rows.length} scenarios into ${dir}`);
}

function gitHead() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: config.root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return 'unknown';
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
