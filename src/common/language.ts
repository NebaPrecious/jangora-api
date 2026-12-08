/** Languages the app and the server's own texts (notifications, AI replies, budget tips) are written in. */
export const LANGUAGES = ['en', 'fr'] as const;
export type Language = (typeof LANGUAGES)[number];
export const DEFAULT_LANGUAGE: Language = 'en';

/** Name Claude is told to write in. */
export const LANGUAGE_NAMES: Record<Language, string> = { en: 'English', fr: 'French' };

export function isLanguage(value: unknown): value is Language {
  return typeof value === 'string' && (LANGUAGES as readonly string[]).includes(value);
}

/**
 * The language for a saved value. Rows saved before language choice hold "English", so names and
 * regional codes ("fr-CM", "French") are understood too; anything unknown is English.
 */
export function resolveLanguage(value: unknown): Language {
  if (typeof value !== 'string') return DEFAULT_LANGUAGE;

  const text = value.trim().toLowerCase();
  if (text === 'fr' || text.startsWith('fr-') || text === 'french' || text === 'français' || text === 'francais') {
    return 'fr';
  }

  return DEFAULT_LANGUAGE;
}

/** Locale for formatting numbers and dates in `language`. */
export function localeOf(language: Language): string {
  return language === 'fr' ? 'fr-FR' : 'en-US';
}

const CATEGORY_LABELS: Record<Language, Record<string, string>> = {
  en: {},
  fr: {
    Food: 'Alimentation',
    Transport: 'Transport',
    Bills: 'Factures',
    Health: 'Santé',
    Entertainment: 'Loisirs',
    Shopping: 'Achats',
    Other: 'Autre',
  },
};

/** An expense category as people read it ("Food" → "Alimentation"). The stored value stays English. */
export function categoryLabel(language: Language, category: string): string {
  return CATEGORY_LABELS[language][category] ?? category;
}
