// Usage code for a contract's examples, generated from the contract: one
// Flutter and one website snippet per example. A platform gets a snippet only
// when its implementation renders the example's variant (a scenario named
// after the variant lists that platform).

const label = (example) => example.description.split(/\s+/)[0].replace(/[^A-Za-z]/g, '');

/** Whether `platform` renders `variant`, judged by the component's scenarios. */
export function rendersVariant(component, platform, variant) {
  if (component.platforms[platform]?.status !== 'implemented') return false;
  if (!variant) return true;
  return component.visualScenarios.some(
    (s) => s.platforms.includes(platform) && s.id.split('/')[1].split('-')[0] === variant,
  );
}

/** `{ id, description, flutter: string|null, web: string|null }` per example. */
export function usageExamples(component, contract) {
  const flutter = component.platforms.flutter;
  const web = component.platforms.web;
  return (contract.examples ?? []).map((example) => {
    const text = label(example);
    return {
      id: example.id,
      description: example.description,
      flutter: rendersVariant(component, 'flutter', example.variant) ? flutterSnippet(flutter.symbol, example, text) : null,
      web: rendersVariant(component, 'web', example.variant) ? webSnippet(web, example, text) : null,
    };
  });
}

/** The Flutter constructor call for an example. */
function flutterSnippet(symbol, example, text) {
  const args = [`label: '${text}'`];
  if (example.variant) args.push(`variant: ${symbol}Variant.${example.variant}`);
  if (example.size) args.push(`size: ${symbol}Size.${example.size}`);
  args.push('onPressed: () {}');
  return `${symbol}(\n${args.map((a) => `  ${a},`).join('\n')}\n)`;
}

/** The website component usage for an example. */
function webSnippet(web, example, text) {
  const attrs = [];
  if (example.variant) attrs.push(`variant="${example.variant}"`);
  if (example.size) attrs.push(`size="${example.size}"`);
  return `---\nimport ${web.symbol} from '../components/${web.path.split('/').pop()}';\n---\n<${web.symbol}${attrs.length ? ` ${attrs.join(' ')}` : ''}>${text}</${web.symbol}>`;
}
