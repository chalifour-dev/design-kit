// Every built page passes axe-core in dark and light, wide and narrow, and
// keeps the desktop density DESIGN.md sets.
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

// The portal is a desktop documentation site: chrome and controls at 14px and
// 32px (measured from Astryx), prose at 15-16px, headings well above both.
// Touch sizes (17px text, 44px controls) belong to coarse pointers only. See
// DESIGN.md.
const CHROME = ['.nav a', '.icon-button', '.side-list a', 'input[type="search"]', 'select', '.segmented label', 'th', 'td'];
const measure = (selectors) => {
  const px = (v) => parseFloat(v);
  const first = (sel) => document.querySelector(sel);
  const body = getComputedStyle(document.body);
  // Type specimens (an inline font-size) show a token at its own size: data, not chrome.
  const chrome = selectors.flatMap((sel) => [...document.querySelectorAll(sel)].filter((e) => !e.style.fontSize).slice(0, 3).map((e) => {
    const r = e.getBoundingClientRect();
    return { sel, size: px(getComputedStyle(e).fontSize), height: Math.round(r.height), visible: r.width > 0 };
  })).filter((c) => c.visible);
  const code = [...document.querySelectorAll(':not(pre) > code')].filter((e) => e.getBoundingClientRect().width > 0).slice(0, 5)
    .map((e) => px(getComputedStyle(e).fontSize) / px(getComputedStyle(e.parentElement).fontSize));
  const h1 = first('h1') && px(getComputedStyle(first('h1')).fontSize);
  return { body: px(body.fontSize), chrome, code, h1 };
};

test('density: desktop chrome is 14px and 32px; prose 15-16px; headings carry the hierarchy', async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  for (const url of ['/', '/foundations/', '/components/', '/components/button/', '/coverage/', '/health/']) {
    await page.goto(`${origin}${url}`, { waitUntil: 'networkidle' });
    const m = await page.evaluate(measure, CHROME);
    assert.ok(m.body >= 15 && m.body <= 16, `${url}: body text is ${m.body}px, not 15-16px`);
    for (const c of m.chrome) {
      assert.ok(c.size <= 14, `${url}: ${c.sel} text is ${c.size}px; chrome and controls are at most 14px`);
      if (!['th', 'td'].includes(c.sel)) assert.ok(c.height <= 36, `${url}: ${c.sel} is ${c.height}px tall; desktop controls are at most 36px`);
    }
    for (const ratio of m.code) assert.ok(ratio >= 0.8 && ratio <= 1, `${url}: inline code is ${ratio.toFixed(2)}x its text; keep it 0.8-1x`);
    if (m.h1) assert.ok(m.h1 >= 2 * 14, `${url}: h1 is ${m.h1}px; at least twice the 14px chrome`);
  }
  await page.close();
});

test('density: on a phone, section headings stay below the page heading', async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  for (const url of ['/foundations/', '/components/button/', '/coverage/', '/health/']) {
    await page.goto(`${origin}${url}`, { waitUntil: 'networkidle' });
    const [h1, h2] = await page.evaluate(() => ['h1', 'h2'].map((t) => Math.max(0, ...[...document.querySelectorAll(t)].map((e) => parseFloat(getComputedStyle(e).fontSize)))));
    assert.ok(h2 < h1, `${url}: h2 is ${h2}px and h1 ${h1}px at 390px; section headings must stay below the page heading`);
  }
  await page.close();
});

test('type follows the reader\'s default font size', async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.goto(`${origin}/components/button/`, { waitUntil: 'networkidle' });
  await page.addStyleTag({ content: 'html { font-size: 20px; }' });
  const [body, nav] = await page.evaluate(() => [document.body, document.querySelector('.nav a')].map((e) => parseFloat(getComputedStyle(e).fontSize)));
  assert.equal(body, 20, 'body text should be 1rem');
  assert.equal(nav, 17.5, 'chrome text should be 0.875rem');
  await page.close();
});

test('prefers-contrast: more raises secondary text to full ink', async () => {
  const context = await browser.newContext({ contrast: 'more' });
  const page = await context.newPage();
  for (const theme of ['light', 'dark']) {
    await page.goto(`${origin}/components/button/?theme=${theme}`, { waitUntil: 'networkidle' });
    const [ink, ink2, ink3] = await page.evaluate(() => ['--p-color-ink', '--p-color-ink-2', '--p-color-ink-3'].map((v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim()));
    assert.equal(ink2, ink, theme);
    assert.equal(ink3, ink, theme);
  }
  await context.close();
});

test('density: a coarse pointer gets 44px controls', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 900 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await page.goto(`${origin}/components/button/`, { waitUntil: 'networkidle' });
  assert.ok(await page.evaluate(() => matchMedia('(pointer: coarse)').matches), 'the emulated phone should report a coarse pointer');
  for (const sel of ['.icon-button', 'input[type="search"]', 'select', '.platform-tabs button']) {
    const height = await page.locator(sel).first().evaluate((e) => e.getBoundingClientRect().height);
    assert.ok(height >= 44, `${sel} is ${height}px tall on a touch screen; touch targets are 44px`);
  }
  await context.close();
});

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
