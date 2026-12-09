import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LANGUAGES, languageOf } from './index';

describe('the languages of the page', () => {
  it.each([
    ['pt-BR', 'pt_BR'],
    ['pt', 'pt_BR'],
    ['en-US', 'en_US'],
    ['fr-FR', 'en_US'],
    [undefined, 'en_US'],
  ] as const)('serves %s in %s', (browser, language) => {
    expect(languageOf(browser)).toBe(language);
  });

  const keysOf = (tree: object, prefix = ''): string[] =>
    Object.entries(tree).flatMap(([key, value]) =>
      typeof value === 'object' && value !== null ? keysOf(value, `${prefix}${key}.`) : [`${prefix}${key}`],
    );

  it('has every key in both languages', () => {
    expect(keysOf(LANGUAGES.pt_BR).sort()).toEqual(keysOf(LANGUAGES.en_US).sort());
  });

  it('has every key the page asks for', () => {
    const root = join(__dirname, '..');
    const sources = ['App.tsx', ...readdirSync(join(root, 'components')).map((f) => join('components', f))];
    const keys = new Set(keysOf(LANGUAGES.en_US));
    const asked = sources.flatMap((file) => [...readFileSync(join(root, file), 'utf8').matchAll(/\bt\('([a-zA-Z_.]+)'/g)].map((m) => m[1]!));
    expect(asked.length).toBeGreaterThan(50);
    // A key with a count may be written in its plural forms, as i18next reads them.
    expect(asked.filter((key) => !keys.has(key) && !(keys.has(`${key}_one`) && keys.has(`${key}_other`)))).toEqual([]);
  });
});
