// Every built page passes axe-core in dark and light, wide and narrow, and
// keeps the desktop density DESIGN.md sets.
// Needs Playwright's Chromium (`pnpm --filter @open-assistant/portal exec playwright install chromium`).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, mkdtempSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
// The build runs as a child `node` from PATH, not process.execPath, which is
// not a plain Node binary when the runner embeds Node.
import { chromium } from 'playwright';
import { patternStory, patternUseCase, writeCatalogueFixtures } from './catalogue-fixtures.mjs';

const require = createRequire(import.meta.url);
const PACKAGE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const work = mkdtempSync(path.join(tmpdir(), 'portal-axe-'));
const out = path.join(work, 'dist');
// The example repository (these tests run in example/).
const registry = JSON.parse(readFileSync('design-system/contracts/build/registry.json', 'utf8'));
const { storybook, widgetbook } = writeCatalogueFixtures(path.join(work, 'catalogues'), registry);
execFileSync('node', [path.join(PACKAGE, 'scripts/build.mjs'), '--out', out, '--storybook', storybook, '--widgetbook', widgetbook], { stdio: 'pipe', env: { ...process.env, DESIGN_ROOT: process.cwd() } });

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.woff': 'font/woff' };
const pages = (function walk(dir) {
  return readdirSync(dir).flatMap((n) => {
    if (dir === out && ['storybook', 'widgetbook'].includes(n)) return [];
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
        if (url === '/components/') {
          await page.getByRole('button', { name: 'Search the design system' }).click();
          await page.getByRole('combobox', { name: 'Search the design system' }).fill('button');
          await page.getByRole('listbox', { name: 'Results' }).waitFor();
          const modal = await page.evaluate(() => window.axe.run(document, { resultTypes: ['violations'] }));
          assert.deepEqual(modal.violations.map((v) => v.id), [], 'open search dialog');
          await page.keyboard.press('Escape');
        }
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
const CHROME = ['.nav a', '.icon-button', '.side-list a', 'input[type="search"]', 'th', 'td'];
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
  for (const sel of ['.icon-button', '.platform-tabs button']) {
    const height = await page.locator(`${sel}:visible`).first().evaluate((e) => e.getBoundingClientRect().height);
    assert.ok(height >= 44, `${sel} is ${height}px tall on a touch screen; touch targets are 44px`);
  }
  await page.getByRole('button', { name: 'Search the design system' }).tap();
  const search = page.getByRole('combobox', { name: 'Search the design system' });
  assert.equal((await search.boundingBox()).height, 44);
  await context.close();
});

test('narrow screens get keyboard-operable platform tabs', async () => {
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
  assert.ok(!(await page.locator('#preview-flutter').isVisible()));
  await page.setViewportSize({ width: 1280, height: 900 });
  assert.ok(!(await tabs.first().isVisible()));
  assert.ok(await page.locator('#preview-flutter').isVisible());
  await page.close();
});

test('scenario links and legacy query parameters drive the previews', async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const componentUrl = `${origin}/components/button/`;
  await page.goto(`${componentUrl}?scenario=unknown&theme=dark&preview-theme=invalid`);
  const section = page.getByRole('region', { name: 'Scenarios' });
  const primary = section.getByRole('link', { name: 'button/primary' });
  const secondary = section.getByRole('link', { name: 'button/secondary' });
  const current = section.locator('[aria-current="true"]');
  const flutter = page.locator('#preview-flutter');
  const web = page.locator('#preview-web');
  await current.filter({ hasText: 'button/primary' }).waitFor();
  assert.equal(new URL(page.url()).searchParams.get('preview-theme'), 'dark');

  await page.getByRole('navigation', { name: 'On this page' }).getByRole('link', { name: 'Scenarios' }).click();
  assert.equal(new URL(page.url()).hash, '#scenarios');
  await secondary.click();
  assert.match(page.url(), /scenario=button%2Fsecondary/);
  assert.equal(await current.textContent(), 'button/secondary');
  assert.ok(await flutter.locator('[data-empty="not-in-scenario"]').isVisible());
  // The fixture Storybook index leaves out the last web scenario.
  assert.ok(await web.locator('[data-empty="missing"]').isVisible());

  await page.reload();
  await current.filter({ hasText: 'button/secondary' }).waitFor();
  assert.ok(await flutter.locator('[data-empty="not-in-scenario"]').isVisible());
  await primary.click();
  assert.equal(await current.textContent(), 'button/primary');
  for (const panel of [flutter, web]) {
    assert.equal(await panel.locator('[data-state-label]').textContent(), 'embedded');
    assert.ok(await panel.locator('iframe').isVisible());
  }

  await page.goto(`${origin}/coverage/`);
  await page.getByRole('link', { name: 'button/secondary' }).click();
  await current.filter({ hasText: 'button/secondary' }).waitFor();
  assert.ok(await flutter.locator('[data-empty="not-in-scenario"]').isVisible());

  await page.goto(`${componentUrl}?scenario=button%2Fprimary&theme=dark&preview-theme=light`);
  await page.waitForLoadState('load');
  assert.equal(new URL(page.url()).searchParams.get('preview-theme'), 'light');
  await page.getByRole('button', { name: 'Dark theme' }).click();
  await page.getByRole('button', { name: 'Dark theme' }).click();
  assert.equal(new URL(page.url()).searchParams.get('preview-theme'), 'dark');
  await page.close();
});

test('scenario descriptions render as the registry text', async () => {
  const registry = JSON.parse(readFileSync('design-system/contracts/build/registry.json', 'utf8'));
  const page = await browser.newPage();
  for (const component of registry.components) {
    await page.goto(`${origin}/components/${component.id}/`);
    const descriptions = page.getByRole('region', { name: 'Scenarios' }).locator('li > span');
    assert.deepEqual(await descriptions.allTextContents(),
      component.visualScenarios.map(({ description }) => description), component.id);
  }
  await page.close();
});

test('the header stays on one row and the nav scrolls independently', async () => {
  const page = await browser.newPage();
  await page.goto(`${origin}/components/`);
  await page.evaluate(() => document.fonts.ready);
  const links = page.getByRole('navigation', { name: 'Portal' }).getByRole('link');
  for (const width of [1280, 1041, 1040, 901, 900, 899, 640, 390, 320]) {
    await page.setViewportSize({ width, height: 700 });
    const [brand, nav, tools] = await Promise.all(
      ['.top .brand', '.top-nav', '.top-tools'].map((sel) => page.locator(sel).boundingBox()),
    );
    const center = ({ y, height }) => y + height / 2;
    assert.ok(Math.abs(center(brand) - center(nav)) < 1, `nav alignment at ${width}px`);
    assert.ok(Math.abs(center(tools) - center(nav)) < 1, `tools alignment at ${width}px`);
    assert.ok(brand.x + brand.width <= nav.x && nav.x + nav.width <= tools.x, `overlap at ${width}px`);
    assert.ok(tools.x + tools.width <= width, `clipped tools at ${width}px`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    if (width <= 390) {
      await links.first().focus();
      for (let i = 1; i < await links.count(); i++) {
        await page.keyboard.press('Tab');
      }
      assert.ok(await links.last().evaluate((link) => {
        const nav = link.closest('nav').getBoundingClientRect();
        const bounds = link.getBoundingClientRect();
        return link === document.activeElement && bounds.left >= nav.left && bounds.right <= nav.right;
      }), `tab to last link at ${width}px`);
    }
  }
  await page.setViewportSize({ width: 901, height: 700 });
  await page.evaluate(() => scrollTo(0, 100));
  const header = await page.locator('.top').boundingBox();
  const sidebar = await page.locator('.side').boundingBox();
  assert.equal(header.y, 0);
  assert.equal(sidebar.y, header.height);
  await page.close();
});

test('the search dialog traps focus, restores it, and keeps keyboard search behavior', async () => {
  const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
  await page.goto(`${origin}/components/`);
  const opener = page.getByRole('button', { name: 'Search the design system' });
  const dialog = page.getByRole('dialog', { name: 'Search the design system' });
  const input = dialog.getByRole('combobox', { name: 'Search the design system' });
  const results = dialog.getByRole('listbox');
  const options = results.getByRole('option');
  const close = dialog.getByRole('button', { name: 'Close' });
  const focused = (locator) => locator.evaluate((e) => e === document.activeElement);
  assert.equal(await page.locator('.top input').count(), 0);
  await opener.click();
  assert.ok(await dialog.evaluate((e) => e.matches(':modal')));
  assert.ok(await focused(input));
  await page.keyboard.press('Tab');
  assert.ok(await focused(close));
  await page.keyboard.press('Tab');
  assert.ok(await focused(input));
  await page.keyboard.press('Shift+Tab');
  assert.ok(await focused(close));
  await page.keyboard.press('Shift+Tab');
  assert.ok(await focused(input));

  await input.fill('BuTtOn');
  await options.first().waitFor();
  assert.equal(await input.getAttribute('aria-expanded'), 'true');
  assert.equal(await options.first().textContent(), 'ButtonComponent');
  await page.keyboard.press('ArrowUp');
  assert.equal(await options.last().getAttribute('aria-selected'), 'true');
  assert.equal(await input.getAttribute('aria-activedescendant'), await options.last().getAttribute('id'));
  await page.keyboard.press('ArrowDown');
  assert.equal(await options.first().getAttribute('aria-selected'), 'true');

  await page.keyboard.press('Escape');
  assert.ok(!(await dialog.isVisible()));
  assert.ok(await focused(opener));
  await page.keyboard.press('Space');
  assert.equal(await input.inputValue(), '');
  assert.ok(!(await results.isVisible()));
  await close.click();
  assert.ok(await focused(opener));

  const navLink = page.getByRole('navigation', { name: 'Portal' }).getByRole('link').first();
  await navLink.focus();
  await page.keyboard.press('/');
  await close.click();
  assert.ok(await focused(navLink));
  await page.setViewportSize({ width: 1280, height: 700 });
  const filter = page.locator('#side-filter');
  await filter.focus();
  await page.keyboard.press('/');
  assert.equal(await filter.inputValue(), '/');
  assert.ok(!(await dialog.isVisible()));

  await opener.click();
  await input.fill('zzz-no-matching-entry');
  await results.getByText('No matches', { exact: true }).waitFor();
  await input.fill('');
  assert.ok(!(await results.isVisible()));
  assert.equal(await input.getAttribute('aria-expanded'), 'false');
  assert.equal(await input.getAttribute('aria-activedescendant'), null);
  await input.fill('button');
  await options.first().waitFor();
  await page.keyboard.press('Enter');
  await page.waitForURL('**/components/button/');
  await page.close();
});

test('a pending search cannot repopulate a cleared or reopened dialog', async () => {
  const page = await browser.newPage();
  let release;
  const paused = new Promise((resolve) => { release = resolve; });
  let requests = 0;
  await page.route('**/search.json', async (route) => {
    requests++;
    await paused;
    await route.continue();
  });
  await page.goto(`${origin}/components/`);
  assert.equal(requests, 0);
  const opener = page.getByRole('button', { name: 'Search the design system' });
  const input = page.getByRole('combobox', { name: 'Search the design system' });
  await opener.click();
  const requested = page.waitForRequest('**/search.json');
  await input.fill('button');
  await requested;
  await input.fill('');
  await page.keyboard.press('Escape');
  await opener.click();
  const response = page.waitForResponse('**/search.json');
  release();
  await (await response).finished();
  await input.fill('zzz-no-matching-entry');
  await page.getByRole('option', { name: 'No matches' }).waitFor();
  assert.equal(requests, 1);
  await page.keyboard.press('Escape');
  await opener.click();
  assert.equal(await input.inputValue(), '');
  assert.equal(await input.getAttribute('aria-expanded'), 'false');
  assert.ok(!(await page.locator('#site-search-results').isVisible()));
  await page.close();
});

for (const width of [1280, 390]) {
  test(`pattern cards load themed, illustrative previews at ${width}px`, async () => {
    const page = await browser.newPage({ viewport: { width, height: 850 } });
    await page.goto(`${origin}/?theme=light`);
    await page.getByRole('navigation', { name: 'Portal' }).getByRole('link', { name: 'Patterns' }).click();
    const card = page.locator('main .card').filter({ hasText: 'One primary action' });
    const title = card.getByRole('link', { name: 'One primary action' });
    const story = card.locator('iframe[title^="Storybook"]');
    const widget = card.locator('iframe[title^="Widgetbook"]');
    await card.scrollIntoViewIfNeeded();

    async function expectPreviews(theme) {
      const widgetTheme = theme === 'dark' ? 'Dark' : 'Light';
      for (const [frame, label, url] of [
        [story, 'Storybook', `/storybook/iframe.html?id=${patternStory}&viewMode=story&globals=theme:${theme}`],
        [widget, 'Widgetbook', `/widgetbook/#/?path=${patternUseCase}&theme=%7Bname%3A${widgetTheme}%7D&preview`],
      ]) {
        await frame.contentFrame().getByText(`${label} profile settings`, { exact: true }).waitFor();
        await frame.contentFrame().getByText('Save changes', { exact: true }).waitFor();
        await frame.contentFrame().getByText('Cancel', { exact: true }).waitFor();
        assert.equal(await frame.getAttribute('src'), url);
        assert.equal(await frame.getAttribute('loading'), 'lazy');
        assert.equal(await frame.getAttribute('tabindex'), '-1');
        assert.equal(await frame.contentFrame().locator('html').evaluate((el) => el.style.colorScheme), theme);
      }
    }

    await expectPreviews('light');
    const oldWidget = await widget.elementHandle();
    const themeToggle = page.getByRole('button', { name: 'Dark theme' });
    await themeToggle.focus();
    await page.keyboard.press('Enter');
    await expectPreviews('dark');
    assert.ok(await oldWidget.evaluate((frame) => !frame.isConnected));
    await widget.contentFrame().locator('[data-focus-attempted]').waitFor();
    await page.waitForFunction(() => document.activeElement?.matches('[data-theme-toggle][aria-pressed="true"]'));
    await page.keyboard.press('Tab');
    assert.ok(await themeToggle.evaluate((button) => document.activeElement !== button));
    assert.notEqual(await page.evaluate(() => document.activeElement.tagName), 'IFRAME');

    const [storyBox, widgetBox] = await Promise.all([story.boundingBox(), widget.boundingBox()]);
    if (width === 390) {
      assert.equal(storyBox.x, widgetBox.x);
      assert.ok(storyBox.y + storyBox.height <= widgetBox.y);
    } else {
      assert.equal(storyBox.y, widgetBox.y);
      assert.ok(storyBox.x + storyBox.width <= widgetBox.x);
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);

    const focus = () => page.evaluate(() => document.activeElement.tagName);
    await title.focus();
    await page.keyboard.press('Tab');
    assert.notEqual(await focus(), 'IFRAME');
    await page.keyboard.press('Shift+Tab');
    assert.ok(await title.evaluate((link) => link === document.activeElement));
    await page.keyboard.press('Enter');
    await page.waitForURL('**/patterns/one-primary-action/');
    await page.close();
  });
}
