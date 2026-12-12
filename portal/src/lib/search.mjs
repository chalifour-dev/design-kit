// The entries the header search looks through, in a stable order.

/** `[{ title, kind, href, terms }]` for the site search. */
export function searchIndex(model) {
  const entries = [
    { title: 'Foundations', kind: 'Page', href: '/foundations/', terms: 'colour color swatches type typography spacing radius motion elevation tokens' },
    { title: 'Components', kind: 'Page', href: '/components/', terms: 'index' },
    { title: 'Patterns', kind: 'Page', href: '/patterns/', terms: 'ux' },
    { title: 'Coverage matrix', kind: 'Page', href: '/coverage/', terms: 'platform scenario flutter web' },
    { title: 'Health', kind: 'Page', href: '/health/', terms: 'metrics coverage exceptions' },
  ];
  for (const c of model.components) {
    entries.push({ title: c.name, kind: 'Component', href: `/components/${c.id}/`, terms: [c.id, c.contract.purpose, c.platforms.flutter?.symbol, c.platforms.web?.symbol].join(' ') });
    for (const s of c.scenarios) {
      entries.push({ title: s.id, kind: 'Scenario', href: `/components/${c.id}/?scenario=${encodeURIComponent(s.id)}`, terms: s.description });
    }
  }
  for (const p of model.patterns) {
    entries.push({ title: p.name, kind: 'Pattern', href: `/patterns/${p.id}/`, terms: [p.id, p.kind, p.contract.purpose].join(' ') });
  }
  for (const c of model.foundations.colors) {
    entries.push({ title: c.name, kind: 'Colour', href: `/foundations/#color-${c.label}`, terms: model.themes.map((t) => c[t]).join(' ') });
  }
  for (const t of model.foundations.type) {
    entries.push({ title: t.label, kind: 'Type', href: `/foundations/#type-${t.prefix.replace(/^--/, '')}`, terms: t.prefix });
  }
  for (const group of ['space', 'radius', 'duration', 'easing']) {
    for (const t of model.foundations[group]) {
      entries.push({ title: t.name, kind: 'Token', href: `/foundations/#${group}`, terms: t.value });
    }
  }
  return entries;
}
