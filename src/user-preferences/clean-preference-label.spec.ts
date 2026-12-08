import { cleanPreferenceLabel } from './user-preferences.service';

describe('cleanPreferenceLabel', () => {
  it.each([
    ['💰 Save More', 'Save More'],
    ['🛡️ Build Emergency Fund', 'Build Emergency Fund'],
    ['📈Grow Wealth', 'Grow Wealth'],
    ['Smart Reminders', 'Smart Reminders'],
    ['  Budget Better ', 'Budget Better'],
  ])('turns "%s" into "%s"', (input, expected) => {
    expect(cleanPreferenceLabel(input)).toBe(expected);
  });
});
