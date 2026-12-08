import { Language, localeOf } from '../../common/language';

/** "12,500 XAF" (or "12 500 XAF" in French) — whole numbers without decimals, otherwise up to 2. */
export function formatMoney(amount: number, currency: string, language: Language = 'en'): string {
  return `${amount.toLocaleString(localeOf(language), { maximumFractionDigits: 2 })} ${currency}`;
}

/** "November" for month 11 ("novembre" in French). */
export function monthName(month: number, language: Language = 'en'): string {
  return new Date(Date.UTC(2000, month - 1, 1)).toLocaleString(localeOf(language), { month: 'long', timeZone: 'UTC' });
}
