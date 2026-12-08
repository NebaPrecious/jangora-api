import { fallbackReplyText, greetingText, languageInstruction, receiptReadText } from './chat-messages';

describe('chat messages', () => {
  it('greets and apologises in the right language', () => {
    expect(greetingText('en')).toContain("I'm your Jangora AI assistant");
    expect(greetingText('fr')).toContain('assistant IA Jangora');
    expect(fallbackReplyText('fr')).toContain('réessayer');
  });

  it('says whether the receipt could be read', () => {
    expect(receiptReadText('en', true)).toContain('I read your receipt');
    expect(receiptReadText('en', false)).toContain("couldn't read");
    expect(receiptReadText('fr', true)).toContain("J'ai lu votre reçu");
    expect(receiptReadText('fr', false)).toContain("pas pu lire");
  });

  it('tells Claude which language to answer in', () => {
    expect(languageInstruction('fr')).toContain('French');
    expect(languageInstruction('en')).toContain('English');
  });
});
