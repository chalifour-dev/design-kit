// Validates the DTCG sources before Style Dictionary sees them.
//
// Style Dictionary resolves references, but it does not know this system's
// rules: every token has one of the types below, an alias points at a token of
// the same type, the dark and light themes define the same tokens, and no two
// tokens produce the same name on any platform. Each rule reports every
// violation, not only the first.

export const TYPES = new Set([
  'color',
  'dimension',
  'duration',
  'cubicBezier',
  'number',
  'fontWeight',
  'fontFamily',
  'typography',
  'shadow',
]);

const REFERENCE = /^\{([^{}]+)\}$/;
const REFERENCE_INSIDE = /\{([^{}]+)\}/g;
const HEX = /^#(?:[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$/;

/** Flattens a DTCG document into `{path, type, value, file}` tokens. */
export function flatten(document, file, inherited = undefined, path = []) {
  const tokens = [];
  const type = document.$type ?? inherited;
  if (Object.hasOwn(document, '$value')) {
    tokens.push({ path: path.join('.'), type, value: document.$value, file });
    return tokens;
  }
  for (const [key, child] of Object.entries(document)) {
    if (key.startsWith('$')) continue;
    if (child === null || typeof child !== 'object' || Array.isArray(child)) {
      tokens.push({ path: [...path, key].join('.'), type, value: child, file, malformed: true });
      continue;
    }
    tokens.push(...flatten(child, file, type, [...path, key]));
  }
  return tokens;
}

function isDimension(value) {
  return (
    value !== null &&
    typeof value === 'object' &&
    typeof value.value === 'number' &&
    value.unit === 'px'
  );
}

function references(value) {
  const found = [];
  const walk = (v) => {
    if (typeof v === 'string') {
      for (const match of v.matchAll(REFERENCE_INSIDE)) found.push(match[1]);
    } else if (Array.isArray(v)) {
      v.forEach(walk);
    } else if (v && typeof v === 'object') {
      Object.values(v).forEach(walk);
    }
  };
  walk(value);
  return found;
}

function shapeError(token) {
  const { type, value } = token;
  if (typeof value === 'string' && REFERENCE.test(value)) return null;
  switch (type) {
    case 'color':
      return HEX.test(value) ? null : 'a colour is #RRGGBB or #RRGGBBAA';
    case 'dimension':
      return isDimension(value) ? null : 'a dimension is {"value": number, "unit": "px"}';
    case 'duration':
      return value && typeof value.value === 'number' && value.unit === 'ms'
        ? null
        : 'a duration is {"value": number, "unit": "ms"}';
    case 'cubicBezier':
      return Array.isArray(value) && value.length === 4 && value.every((n) => typeof n === 'number')
        ? null
        : 'a cubic Bézier is four numbers';
    case 'number':
      return typeof value === 'number' ? null : 'a number is a JSON number';
    case 'fontWeight':
      return Number.isInteger(value) && value >= 100 && value <= 900 ? null : 'a weight is 100 to 900';
    case 'fontFamily':
      return Array.isArray(value) && value.length > 0 && value.every((f) => typeof f === 'string')
        ? null
        : 'a family is a non-empty list of names';
    case 'typography': {
      const required = ['fontSize', 'fontWeight', 'lineHeight', 'letterSpacing'];
      const missing = required.filter((k) => !(k in (value ?? {})));
      return missing.length ? `typography is missing ${missing.join(', ')}` : null;
    }
    case 'shadow':
      return Array.isArray(value) &&
        value.every((s) => ['color', 'offsetX', 'offsetY', 'blur', 'spread'].every((k) => k in s))
        ? null
        : 'a shadow is a list of {color, offsetX, offsetY, blur, spread}';
    default:
      return null;
  }
}

/** Platform names a path produces, used to find collisions. */
export function names(path) {
  const parts = path.split('.').flatMap((p) => p.split('-'));
  const kebab = parts.join('-').toLowerCase();
  const camel = parts
    .map((p, i) => (i === 0 ? p.toLowerCase() : p.charAt(0).toUpperCase() + p.slice(1).toLowerCase()))
    .join('');
  return { kebab, camel };
}

/**
 * Validates one theme's token set (the shared sources plus that theme's
 * files). Returns a list of messages; empty means valid.
 */
export function validateTheme(tokens) {
  const errors = [];
  const byPath = new Map();
  for (const token of tokens) {
    if (byPath.has(token.path)) {
      errors.push(`${token.path}: defined in both ${byPath.get(token.path).file} and ${token.file}`);
      continue;
    }
    byPath.set(token.path, token);
  }

  for (const token of tokens) {
    const where = `${token.path} (${token.file})`;
    if (token.malformed) {
      errors.push(`${where}: not a token or a group`);
      continue;
    }
    if (!TYPES.has(token.type)) {
      errors.push(`${where}: unknown or missing $type ${JSON.stringify(token.type)}`);
      continue;
    }
    const shape = shapeError(token);
    if (shape) errors.push(`${where}: ${shape}`);
    for (const ref of references(token.value)) {
      const target = byPath.get(ref);
      if (!target) {
        errors.push(`${where}: references {${ref}}, which does not exist`);
      } else if (typeof token.value === 'string' && REFERENCE.test(token.value) && target.type !== token.type) {
        errors.push(`${where}: a ${token.type} cannot alias {${ref}}, a ${target.type}`);
      }
    }
  }

  // Cycles: follow every alias chain.
  for (const token of tokens) {
    const seen = [token.path];
    let stack = references(token.value);
    const visited = new Set();
    while (stack.length) {
      const ref = stack.pop();
      if (ref === token.path) {
        errors.push(`${token.path}: reference cycle through ${seen.slice(1).join(' → ') || 'itself'}`);
        break;
      }
      if (visited.has(ref)) continue;
      visited.add(ref);
      const target = byPath.get(ref);
      if (target) {
        seen.push(ref);
        stack = stack.concat(references(target.value));
      }
    }
  }

  // Collisions: two paths that print as the same CSS or code name.
  for (const style of ['kebab', 'camel']) {
    const owners = new Map();
    for (const token of tokens) {
      const name = names(token.path)[style];
      if (owners.has(name) && owners.get(name) !== token.path) {
        errors.push(`${token.path} and ${owners.get(name)} both produce the ${style} name "${name}"`);
      }
      owners.set(name, token.path);
    }
  }
  return errors;
}

/** Every token a themed file defines must be defined by every other theme. */
export function validateThemes(themed) {
  const errors = [];
  const sets = Object.entries(themed).map(([theme, tokens]) => [theme, new Set(tokens.map((t) => t.path))]);
  for (const [theme, paths] of sets) {
    for (const [other, otherPaths] of sets) {
      if (theme === other) continue;
      for (const path of paths) {
        if (!otherPaths.has(path)) errors.push(`${path}: defined for ${theme} but missing from ${other}`);
      }
    }
  }
  return errors;
}
