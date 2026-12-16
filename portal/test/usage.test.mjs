// Usage snippets are generated only for the platforms a component implements.
import assert from 'node:assert/strict';
import test from 'node:test';
import { usageExamples } from '../src/lib/usage.mjs';

const contract = { examples: [{ id: 'save', description: 'Save on a form.', variant: 'primary', size: 'md' }] };

test('a web-only component gets a web snippet and no Flutter snippet', () => {
  const component = {
    platforms: { web: { status: 'implemented', symbol: 'Button', path: 'src/components/Button.astro' } },
    visualScenarios: [{ id: 'button/primary', platforms: ['web'] }],
  };
  const [example] = usageExamples(component, contract);
  assert.equal(example.flutter, null);
  assert.match(example.web, /<Button variant="primary" size="md">Save<\/Button>/);
});

test('a Flutter-only component gets a Flutter snippet and no web snippet', () => {
  const component = {
    platforms: { flutter: { status: 'implemented', symbol: 'AppButton' } },
    visualScenarios: [{ id: 'button/primary', platforms: ['flutter'] }],
  };
  const [example] = usageExamples(component, contract);
  assert.equal(example.web, null);
  assert.match(example.flutter, /variant: AppButtonVariant\.primary/);
});
