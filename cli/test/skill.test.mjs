// The agent skills under skills/: valid frontmatter, and every relative
// link points at a file that exists.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SKILLS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../skills');

for (const name of readdirSync(SKILLS)) {
  const dir = path.join(SKILLS, name);
  const markdown = readdirSync(dir, { recursive: true }).filter((f) => String(f).endsWith('.md'));

  test(`${name}: SKILL.md has a name matching its directory and a description`, () => {
    const text = readFileSync(path.join(dir, 'SKILL.md'), 'utf8');
    const front = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1];
    assert.ok(front, 'frontmatter');
    assert.equal(/^name: (.+)$/m.exec(front)?.[1], name);
    const description = /^description: (.+)$/m.exec(front)?.[1] ?? '';
    assert.ok(description.length > 50 && description.length <= 1024, 'description length');
  });

  test(`${name}: relative links resolve`, () => {
    for (const file of markdown) {
      const text = readFileSync(path.join(dir, file), 'utf8');
      for (const [, target] of text.matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)) {
        if (/^[a-z]+:/.test(target)) continue;
        assert.ok(existsSync(path.resolve(dir, path.dirname(file), target)), `${file} links ${target}`);
      }
    }
  });
}
