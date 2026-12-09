/**
 * The languages of the page, `en_US` and `pt_BR`, as in MemorySmith; the
 * language the person chose in the account menu, or else the browser's,
 * chooses, and anything else falls back to `en_US`.
 */

import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';
import en_US from './en_US.json';
import pt_BR from './pt_BR.json';
import { storedLanguage } from '../preferences';

export const LANGUAGES = { en_US, pt_BR } as const;

export function languageOf(browser: string | undefined): keyof typeof LANGUAGES {
  return browser?.toLowerCase().startsWith('pt') ? 'pt_BR' : 'en_US';
}

export async function startI18n(browser: string | undefined = globalThis.navigator?.language): Promise<void> {
  const stored = storedLanguage();
  await i18next.use(initReactI18next).init({
    resources: { en_US: { translation: en_US }, pt_BR: { translation: pt_BR } },
    lng: stored === 'en_US' || stored === 'pt_BR' ? stored : languageOf(browser),
    fallbackLng: 'en_US',
    interpolation: { escapeValue: false },
  });
}
