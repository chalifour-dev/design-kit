// The scenario → URL rules a repository's Storybook and Widgetbook follow
// (see src/lib/previews.mjs).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { storybookUrl, storyIdForScenario, widgetbookPath, widgetbookTheme, widgetbookUrl, rendersScenario, patternPreviews } from '../src/lib/previews.mjs';

// The example's registry (these tests run in example/).
const registry = JSON.parse(readFileSync('design-system/contracts/build/registry.json', 'utf8'));

test('a story id is the scenario id with its slash as --', () => {
  assert.equal(storyIdForScenario('button/primary'), 'button--primary');
  assert.equal(storyIdForScenario('button/primary-disabled'), 'button--primary-disabled');
  assert.throws(() => storyIdForScenario('Button/Primary'), /Not a scenario id/);
  assert.throws(() => storyIdForScenario('button'), /Not a scenario id/);
});

test('the Storybook URL selects the story and the theme global', () => {
  assert.equal(storybookUrl('button/primary', 'light'), '/storybook/iframe.html?id=button--primary&viewMode=story&globals=theme:light');
  assert.equal(storybookUrl('button/primary', 'sepia'), '/storybook/iframe.html?id=button--primary&viewMode=story&globals=theme:sepia');
  assert.throws(() => storybookUrl('button/primary', 'Not A Theme'), /Unknown theme/);
});

test('the Widgetbook path is the flutter catalogue path plus the scenario suffix', () => {
  assert.equal(widgetbookPath('button/primary', 'controls/appbutton'), 'controls/appbutton/primary');
  assert.equal(widgetbookPath('button/secondary-small', 'Controls/App Button'), 'controls/app-button/secondary-small');
  assert.throws(() => widgetbookPath('button/primary', undefined), /No Flutter catalogue path/);
});

test("a build's scenarios.json wins over the derived path", () => {
  const map = { theme: { dark: 'Night', light: 'Day' }, scenarios: { 'button/primary': 'x/y/z' } };
  assert.equal(widgetbookPath('button/primary', 'controls/appbutton', map), 'x/y/z');
  assert.equal(widgetbookTheme('light', map), 'Day');
  assert.equal(widgetbookUrl('button/primary', 'dark', 'controls/appbutton', map), '/widgetbook/#/?path=x/y/z&theme=%7Bname%3ANight%7D&preview');
});

test('the Widgetbook URL names the ThemeAddon theme', () => {
  assert.equal(widgetbookUrl('button/primary', 'light', 'controls/appbutton'), '/widgetbook/#/?path=controls/appbutton/primary&theme=%7Bname%3ALight%7D&preview');
  assert.equal(widgetbookTheme('dark'), 'Dark');
});

test('every registry flutter scenario derives a path from its catalogue entry', () => {
  for (const c of registry.components) {
    for (const s of c.visualScenarios.filter((x) => x.platforms.includes('flutter'))) {
      assert.match(widgetbookPath(s.id, c.platforms.flutter.catalogue), /^[a-z0-9-]+(\/[a-z0-9-]+)+$/, s.id);
    }
  }
});

test('rendersScenario reads only what a build supplies', () => {
  assert.equal(rendersScenario({ present: false }, 'web', 'button/primary'), null);
  assert.equal(rendersScenario({ present: true, storyIds: null }, 'web', 'button/primary'), null);
  assert.equal(rendersScenario({ present: true, storyIds: ['button--primary'] }, 'web', 'button/primary'), true);
  assert.equal(rendersScenario({ present: true, storyIds: ['button--primary'] }, 'web', 'button/signal'), false);
  assert.equal(rendersScenario({ present: true, map: { scenarios: { 'button/danger': 'a/b/c' } } }, 'flutter', 'button/danger'), true);
  assert.equal(rendersScenario({ present: true, map: { scenarios: {} } }, 'flutter', 'button/danger'), false);
});

test('pattern IDs keep their contract spelling and only configured platforms get previews', () => {
  const builds = {
    web: { present: true, storyIds: ['pattern-legacy--name---default'] },
    flutter: { present: true, map: { scenarios: { 'pattern-legacy--name-/default': 'patterns/legacy/view' } } },
  };
  assert.deepEqual(patternPreviews('legacy--name-', builds, ['web'], ['sepia']), [{
    label: 'Storybook',
    urls: { sepia: '/storybook/iframe.html?id=pattern-legacy--name---default&viewMode=story&globals=theme:sepia' },
  }]);
  assert.deepEqual(patternPreviews('legacy--name-', builds, ['flutter'], ['sepia']), [{
    label: 'Widgetbook',
    urls: { sepia: '/widgetbook/#/?path=patterns/legacy/view&theme=%7Bname%3ASepia%7D&preview' },
  }]);
});
