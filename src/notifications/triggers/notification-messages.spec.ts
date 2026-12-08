import {
  budgetAlertText,
  goalAchievedText,
  monthlyReportText,
  savingsNudgeText,
  spendingReminderText,
  streakText,
  weeklyDigestText,
} from './notification-messages';

describe('notification messages', () => {
  const summary = { spent: 45000, expenseCount: 6, income: 100000, topCategory: 'Food' };

  it('writes the fixed reminders in French', () => {
    expect(spendingReminderText('fr').title).toBe('Notez vos dépenses du jour');
    expect(savingsNudgeText('fr').title).toBe("C'est le moment d'épargner");
    expect(spendingReminderText('en').title).toBe("Log today's spending");
  });

  it('mentions the goal, the amount and the streak', () => {
    expect(goalAchievedText('fr', 'Téléphone', 150000, 'XAF').body).toContain('« Téléphone »');
    expect(goalAchievedText('en', 'Phone', 150000, 'XAF').body).toBe('You reached your "Phone" goal of 150,000 XAF. Well done!');
    expect(streakText('fr', 7).title).toBe("Série d'épargne de 7 jours");
    expect(streakText('en', 7).title).toBe('7-day savings streak');
  });

  it('writes the weekly digest with the category in the right language', () => {
    expect(weeklyDigestText('en', summary, 'XAF').body).toBe(
      'You spent 45,000 XAF across 6 expenses, mostly on Food and earned 100,000 XAF this week.',
    );
    const fr = weeklyDigestText('fr', summary, 'XAF');
    expect(fr.title).toBe('Votre semaine en chiffres');
    expect(fr.body).toContain('surtout en Alimentation');
    expect(fr.body).toContain('gagné');
    expect(fr.body.endsWith('cette semaine.')).toBe(true);
  });

  it('says so when nothing was spent', () => {
    expect(weeklyDigestText('en', { ...summary, expenseCount: 0, spent: 0, topCategory: null }, 'XAF').body).toContain('You logged no spending');
    expect(weeklyDigestText('fr', { ...summary, expenseCount: 0, spent: 0, topCategory: null }, 'XAF').body).toContain(
      "Vous n'avez enregistré aucune dépense",
    );
  });

  it('writes the monthly report', () => {
    expect(monthlyReportText('en', 'November', summary, 'XAF')).toEqual({
      title: 'Your November report',
      body: 'In November, you earned 100,000 XAF and spent 45,000 XAF, mostly on Food.',
    });
    const fr = monthlyReportText('fr', 'novembre', summary, 'XAF');
    expect(fr.title).toBe('Votre bilan de novembre');
    expect(fr.body).toContain('vous avez gagné');
    expect(fr.body).toContain('et dépensé');
  });

  describe('budget alerts', () => {
    const base = { spent: 95000, budget: 100000, currency: 'XAF' };

    it('keeps the English wording', () => {
      expect(budgetAlertText('en', { ...base, threshold: 90, category: null })).toEqual({
        title: "You're close to your budget",
        body: "You've spent 95,000 XAF of your 100,000 XAF monthly budget. 5,000 XAF left this month.",
      });
      expect(budgetAlertText('en', { ...base, spent: 120000, threshold: 100, category: 'Food' }).title).toBe(
        "You're over your Food budget",
      );
    });

    it('writes each threshold in French', () => {
      expect(budgetAlertText('fr', { ...base, threshold: 70, category: null }).title).toBe('70 % de votre budget utilisé');
      expect(budgetAlertText('fr', { ...base, threshold: 90, category: 'Food' }).title).toBe('Vous approchez de votre budget Alimentation');
      const exceeded = budgetAlertText('fr', { ...base, spent: 120000, threshold: 100, category: null });
      expect(exceeded.title).toBe('Vous avez dépassé votre budget');
      expect(exceeded.body).toContain('soit');
      expect(exceeded.body).toContain('de trop');
    });
  });
});
