import { Language, LANGUAGE_NAMES } from '../common/language';

/** Texts the assistant itself posts (not written by Claude), in each language. */

export function greetingText(language: Language): string {
  return language === 'fr'
    ? "Bonjour, je suis votre assistant IA Jangora. Posez-moi vos questions sur vos dépenses, votre épargne ou votre budget : je peux aussi expliquer des notions financières et partager des conseils pour vous aider à économiser davantage."
    : "Hi, I'm your Jangora AI assistant. Ask me about your spending, savings or budgeting, and I can explain financial concepts or share tips to help you save more.";
}

export function fallbackReplyText(language: Language): string {
  return language === 'fr'
    ? "J'ai du mal à réfléchir en ce moment. Veuillez réessayer dans un instant."
    : "I'm having trouble reaching my brain right now. Please try again in a moment.";
}

export function receiptReadText(language: Language, readable: boolean): string {
  if (language === 'fr') {
    return readable
      ? "J'ai lu votre reçu. Vérifiez les détails ci-dessous, puis enregistrez-le comme dépense."
      : "Je n'ai pas pu lire ce reçu. Essayez une photo plus nette où le total est visible, ou ajoutez la dépense vous-même depuis l'onglet Dépenses.";
  }

  return readable
    ? 'I read your receipt. Check the details below, then save it as an expense.'
    : "I couldn't read that receipt. Try a clearer photo with the total visible, or add the expense yourself from the Expenses tab.";
}

/** One line for Claude's system prompt so replies come back in the user's language. */
export function languageInstruction(language: Language): string {
  return `Always write your reply in ${LANGUAGE_NAMES[language]}, whatever language the account data below is in.`;
}
