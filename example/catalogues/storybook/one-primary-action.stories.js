import button from '../../web/src/components/Button.html?raw';
import '../../design-system/tokens/build/css/tokens.css';
import '../../web/src/styles/site.css';

export default {
  id: 'pattern-one-primary-action',
  title: 'Patterns/One primary action',
  parameters: { layout: 'fullscreen' },
};

export const Default = {
  render(_args, { globals }) {
    document.documentElement.dataset.theme = globals.theme === 'dark' ? 'dark' : 'light';
    const action = (variant, label) => button.replace('{{variant}}', variant).replace('{{label}}', label);
    return `<main>
      <h1>Profile settings</h1>
      <div style="display: flex; flex-wrap: wrap; gap: var(--ds-space-sm)">
        ${action('primary', 'Save changes')}
        ${action('secondary', 'Cancel')}
      </div>
    </main>`;
  },
};
