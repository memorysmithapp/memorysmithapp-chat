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

  it('has every key in both languages', () => {
    expect(Object.keys(LANGUAGES.pt_BR).sort()).toEqual(Object.keys(LANGUAGES.en_US).sort());
  });
});
