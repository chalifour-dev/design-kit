#!/usr/bin/env node
// Screenshots a served portal and reports what each embedded preview did.
//
//   node scripts/screenshots.mjs --base http://localhost:8080 --out <dir>
//
// Fails when a page logs a Content-Security-Policy violation or an error.
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const { values } = parseArgs({ options: { base: { type: 'string' }, out: { type: 'string' } } });
if (!values.base || !values.out) throw new Error('usage: --base <url> --out <dir>');
const out = path.resolve(process.env.INIT_CWD ?? process.cwd(), values.out);
mkdirSync(out, { recursive: true });

const shots = [
  { name: 'overview', url: '/', width: 1280 },
  { name: 'foundations', url: '/foundations/', width: 1280 },
  { name: 'foundations-light', url: '/foundations/?theme=light', width: 1280 },
  { name: 'component-button', url: '/components/button/', width: 1440, wait: true },
  { name: 'component-button-light', url: '/components/button/?scenario=button%2Fsecondary-small&preview-theme=light&theme=light', width: 1440, wait: true },
  { name: 'component-button-single-platform', url: '/components/button/?scenario=button%2Fdanger', width: 1440, wait: true },
  { name: 'coverage', url: '/coverage/', width: 1280 },
  { name: 'health', url: '/health/', width: 1280, full: true },
  { name: 'component-button-narrow', url: '/components/button/', width: 390, wait: true },
];

const browser = await chromium.launch();
const problems = [];
for (const shot of shots) {
  const page = await browser.newPage({ viewport: { width: shot.width, height: 900 }, deviceScaleFactor: 1 });
  page.on('console', (m) => {
    if (m.type() === 'error' || /Content Security Policy/i.test(m.text())) problems.push(`${shot.name}: ${m.text()}`);
  });
  page.on('pageerror', (e) => problems.push(`${shot.name}: ${e.message}`));
  await page.goto(new URL(shot.url, values.base).href, { waitUntil: 'networkidle' });
  if (shot.wait) {
    for (const frame of page.frames().filter((f) => f !== page.mainFrame() && f.url() !== 'about:blank')) {
      const element = await frame.frameElement();
      if (!(await element.isVisible())) continue;
      // Flutter mounts a flutter-view; Storybook renders into #storybook-root.
      await frame.waitForSelector('flutter-view, #storybook-root > *', { timeout: 30_000 }).catch(() => problems.push(`${shot.name}: ${frame.url()} rendered nothing`));
    }
    await page.waitForTimeout(2500);
    const frames = page.frames().filter((f) => f !== page.mainFrame()).map((f) => f.url());
    console.log(`${shot.name}: frames ${frames.length ? frames.join(' | ') : 'none'}`);
  }
  await page.screenshot({ path: path.join(out, `${shot.name}.png`), fullPage: shot.full ?? false });
  await page.close();
}
await browser.close();
if (problems.length) {
  console.error(problems.join('\n'));
  process.exitCode = 1;
}
