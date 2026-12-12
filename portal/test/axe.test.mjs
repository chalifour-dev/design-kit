// Every built page passes axe-core in dark and light, wide and narrow.
// Needs Playwright's Chromium (`pnpm --filter @open-assistant/portal exec playwright install chromium`).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, mkdtempSync, readdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
// The build runs as a child `node` from PATH, not process.execPath, which is
// not a plain Node binary when the runner embeds Node.
import { chromium } from 'playwright';

const require = createRequire(import.meta.url);
const PACKAGE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(mkdtempSync(path.join(tmpdir(), 'portal-axe-')), 'dist');
// The example repository (these tests run in example/).
execFileSync('node', [path.join(PACKAGE, 'scripts/build.mjs'), '--out', out, '--storybook', 'none', '--widgetbook', 'none'], { stdio: 'pipe', env: { ...process.env, DESIGN_ROOT: process.cwd() } });

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.woff': 'font/woff' };
const pages = (function walk(dir) {
  return readdirSync(dir).flatMap((n) => {
    const full = path.join(dir, n);
    return statSync(full).isDirectory() ? walk(full) : n === 'index.html' ? ['/' + path.relative(out, dir).split(path.sep).join('/')] : [];
  });
})(out).map((p) => (p === '/' ? p : `${p}/`)).sort();

let server;
let browser;
let origin;

before(async () => {
  server = createServer((req, res) => {
    let file = path.join(out, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (existsSync(file) && statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (!existsSync(file)) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  server?.close();
});

for (const width of [1280, 390]) {
  for (const theme of ['dark', 'light']) {
    test(`axe: every page, ${theme}, ${width}px`, async () => {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      for (const url of pages) {
        await page.goto(`${origin}${url}?theme=${theme}`, { waitUntil: 'networkidle' });
        assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), theme, url);
        await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
        const result = await page.evaluate(() => window.axe.run(document, { resultTypes: ['violations'] }));
        const violations = result.violations.map((v) => `${url} ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
        assert.deepEqual(violations, [], violations.join('\n'));
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        assert.ok(overflow <= 0, `${url} scrolls sideways by ${overflow}px at ${width}px`);
      }
      assert.deepEqual(errors, []);
      await page.close();
    });
  }
}

test('the shared controls drive both previews; narrow screens get platform tabs', async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 900 } });
  await page.goto(`${origin}/components/button/`, { waitUntil: 'networkidle' });
  const tabs = page.getByRole('tab');
  assert.equal(await tabs.count(), 2);
  assert.ok(await page.locator('#preview-flutter').isVisible());
  assert.ok(!(await page.locator('#preview-web').isVisible()));
  await tabs.first().focus();
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.getByRole('tab', { name: 'Website' }).getAttribute('aria-selected'), 'true');
  assert.ok(await page.locator('#preview-web').isVisible());
  // button/secondary is web only in the example: the Flutter panel says so.
  await page.selectOption('[data-scenario-select]', 'button/secondary');
  assert.match(page.url(), /scenario=button%2Fsecondary/);
  assert.equal(await page.locator('#preview-flutter [data-empty="not-in-scenario"]').getAttribute('hidden'), null);
  await page.setViewportSize({ width: 1280, height: 900 });
  assert.ok(!(await tabs.first().isVisible()));
  assert.ok(await page.locator('#preview-flutter').isVisible());
  await page.close();
});

test('the site search is reachable by keyboard', async () => {
  const page = await browser.newPage();
  await page.goto(`${origin}/`, { waitUntil: 'networkidle' });
  await page.keyboard.press('/');
  await page.keyboard.type('button');
  await page.waitForSelector('#site-search-results [role="option"]');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.waitForURL(/\/components\/button\//);
  await page.close();
});
