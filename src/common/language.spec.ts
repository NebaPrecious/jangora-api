import { ExpenseCategory } from '../expenses/entities/expense.entity';
import { categoryLabel, isLanguage, localeOf, resolveLanguage } from './language';

describe('language', () => {
  it.each([
    ['fr', 'fr'],
    ['FR', 'fr'],
    ['fr-CM', 'fr'],
    ['French', 'fr'],
    ['Français', 'fr'],
    ['en', 'en'],
    ['English', 'en'],
    ['de', 'en'],
    ['', 'en'],
    [null, 'en'],
    [undefined, 'en'],
    [42, 'en'],
  ])('reads %p as %s', (value, expected) => {
    expect(resolveLanguage(value)).toBe(expected);
  });

  it('accepts only the supported codes', () => {
    expect(isLanguage('en')).toBe(true);
    expect(isLanguage('fr')).toBe(true);
    expect(isLanguage('French')).toBe(false);
    expect(isLanguage(undefined)).toBe(false);
  });

  it('formats for the language', () => {
    expect(localeOf('fr')).toBe('fr-FR');
    expect(localeOf('en')).toBe('en-US');
  });

  it('translates expense categories, keeping English and unknown ones as they are', () => {
    expect(categoryLabel('fr', 'Food & Drinks')).toBe('Alimentation et boissons');
    expect(categoryLabel('fr', 'Financial expenses')).toBe('Frais financiers');
    expect(categoryLabel('fr', 'Food')).toBe('Alimentation'); // old name
    expect(categoryLabel('fr', 'School fees')).toBe('School fees'); // custom categories pass through
    expect(categoryLabel('fr', 'Mystery')).toBe('Mystery');
    expect(categoryLabel('en', 'Food')).toBe('Food');
  });
});

describe('categoryLabel for the built-in categories', () => {
  it('has French for every one', () => {
    expect(Object.values(ExpenseCategory).map((name) => categoryLabel('fr', name))).toEqual([
      'Alimentation et boissons',
      'Achats',
      'Logement',
      'Véhicule',
      'Transport',
      'Vie et loisirs',
      'Communication',
      'Investissements',
      'Frais financiers',
      'Santé',
      'Autre',
    ]);
  });
});
