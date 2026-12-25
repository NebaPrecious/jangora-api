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
  // Built-in categories (src/expenses/entities/expense.entity.ts ExpenseCategory). Custom categories
  // are the user's own words and are shown as they typed them.
  fr: {
    'Food & Drinks': 'Alimentation et boissons',
    Shopping: 'Achats',
    Housing: 'Logement',
    Vehicle: 'Véhicule',
    Transportation: 'Transport',
    'Life & Entertainment': 'Vie et loisirs',
    Communication: 'Communication',
    Investments: 'Investissements',
    'Financial expenses': 'Frais financiers',
    Health: 'Santé',
    Other: 'Autre',
    // Old names (renamed in stored data at startup), with the labels they always had.
    Food: 'Alimentation',
    Transport: 'Transport',
    Bills: 'Factures',
    Entertainment: 'Loisirs',
  },
};

/** An expense category as people read it ("Food & Drinks" → "Alimentation et boissons"). The stored value stays English. */
export function categoryLabel(language: Language, category: string): string {
  return CATEGORY_LABELS[language][category] ?? category;
}
