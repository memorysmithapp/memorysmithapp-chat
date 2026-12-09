/**
 * What the person chooses in the account menu, kept in this browser: the
 * theme, as MemorySmith offers it (light, dark, or the system's), and the
 * language of the page.
 */

export type ThemeChoice = 'light' | 'dark' | 'system';

const THEME_KEY = 'chat.theme';
const LANGUAGE_KEY = 'chat.language';

export function themeOf(choice: ThemeChoice, systemDark: boolean): 'light' | 'dark' {
  return choice === 'dark' || (choice === 'system' && systemDark) ? 'dark' : 'light';
}

const storage = (): Storage | null => (typeof localStorage === 'undefined' ? null : localStorage);
const systemDark = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches;

export function storedTheme(): ThemeChoice {
  const stored = storage()?.getItem(THEME_KEY);
  return stored === 'light' || stored === 'dark' ? stored : 'system';
}

export function applyTheme(choice: ThemeChoice): void {
  storage()?.setItem(THEME_KEY, choice);
  document.documentElement.dataset['theme'] = themeOf(choice, systemDark());
}

export function storedLanguage(): string | null {
  return storage()?.getItem(LANGUAGE_KEY) ?? null;
}

export function storeLanguage(language: string): void {
  storage()?.setItem(LANGUAGE_KEY, language);
}
