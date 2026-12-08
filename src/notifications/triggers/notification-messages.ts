import { categoryLabel, Language } from '../../common/language';
import { formatMoney } from './format';

export interface NotificationText {
  title: string;
  body: string;
}

/** Wording of every notification the server writes, in each language. English matches what users already see. */

export function spendingReminderText(language: Language): NotificationText {
  return language === 'fr'
    ? {
        title: 'Notez vos dépenses du jour',
        body: "Ajoutez vos dépenses d'aujourd'hui pour garder votre budget et votre solde à jour.",
      }
    : {
        title: "Log today's spending",
        body: "Add today's expenses now so your budget and balance stay accurate.",
      };
}

export function savingsNudgeText(language: Language): NotificationText {
  return language === 'fr'
    ? {
        title: "C'est le moment d'épargner",
        body: "Mettez un peu de côté aujourd'hui pour garder votre série d'épargne.",
      }
    : {
        title: 'Time to save',
        body: 'Put a little into your savings today to keep your streak going.',
      };
}

export function goalAchievedText(language: Language, goalName: string, targetAmount: number, currency: string): NotificationText {
  const target = formatMoney(targetAmount, currency, language);

  return language === 'fr'
    ? { title: 'Objectif atteint', body: `Vous avez atteint votre objectif « ${goalName} » de ${target}. Bravo !` }
    : { title: 'Goal achieved', body: `You reached your "${goalName}" goal of ${target}. Well done!` };
}

export function streakText(language: Language, days: number): NotificationText {
  return language === 'fr'
    ? {
        title: `Série d'épargne de ${days} jours`,
        body: `Vous avez épargné ${days} jours d'affilée. Continuez comme ça !`,
      }
    : {
        title: `${days}-day savings streak`,
        body: `You've saved ${days} days in a row. Keep it going!`,
      };
}

export interface PeriodFigures {
  spent: number;
  expenseCount: number;
  income: number;
  topCategory: string | null;
}

export function weeklyDigestText(language: Language, summary: PeriodFigures, currency: string): NotificationText {
  const fr = language === 'fr';
  const money = (amount: number) => formatMoney(amount, currency, language);
  const top = summary.topCategory ? categoryLabel(language, summary.topCategory) : null;

  const spent = summary.expenseCount
    ? fr
      ? `Vous avez dépensé ${money(summary.spent)} sur ${summary.expenseCount} ${
          summary.expenseCount === 1 ? 'dépense' : 'dépenses'
        }${top ? `, surtout en ${top}` : ''}`
      : `You spent ${money(summary.spent)} across ${summary.expenseCount} ${
          summary.expenseCount === 1 ? 'expense' : 'expenses'
        }${top ? `, mostly on ${top}` : ''}`
    : fr
      ? "Vous n'avez enregistré aucune dépense"
      : 'You logged no spending';
  const earned = summary.income ? `${fr ? 'gagné' : 'earned'} ${money(summary.income)}` : '';
  const parts = [spent, earned].filter(Boolean);

  return fr
    ? { title: 'Votre semaine en chiffres', body: `${parts.join(' et ')} cette semaine.` }
    : { title: 'Your week in money', body: `${parts.join(' and ')} this week.` };
}

export function monthlyReportText(language: Language, month: string, summary: PeriodFigures, currency: string): NotificationText {
  const fr = language === 'fr';
  const money = (amount: number) => formatMoney(amount, currency, language);
  const top = summary.topCategory ? categoryLabel(language, summary.topCategory) : null;

  const earned = summary.income ? `${fr ? 'vous avez gagné' : 'you earned'} ${money(summary.income)}` : '';
  const spent = summary.expenseCount
    ? fr
      ? `${earned ? 'et ' : 'vous avez '}dépensé ${money(summary.spent)}${top ? `, surtout en ${top}` : ''}`
      : `${earned ? 'and ' : 'you '}spent ${money(summary.spent)}${top ? `, mostly on ${top}` : ''}`
    : '';
  const sentence = [earned, spent].filter(Boolean).join(' ');

  return fr
    ? { title: `Votre bilan de ${month}`, body: `En ${month}, ${sentence}.` }
    : { title: `Your ${month} report`, body: `In ${month}, ${sentence}.` };
}

export interface BudgetAlertFigures {
  /** 70, 90 or 100 (100 means exceeded). */
  threshold: number;
  /** null for the overall monthly budget, otherwise the expense category. */
  category: string | null;
  spent: number;
  budget: number;
  currency: string;
}

export function budgetAlertText(language: Language, figures: BudgetAlertFigures): NotificationText {
  const fr = language === 'fr';
  const money = (amount: number) => formatMoney(amount, figures.currency, language);
  const isExceeded = figures.threshold === 100;
  const isTotal = figures.category === null;
  const category = figures.category ? categoryLabel(language, figures.category) : '';
  const label = isTotal ? (fr ? 'budget mensuel' : 'monthly budget') : fr ? `budget ${category}` : `${category} budget`;
  const subject = isTotal ? 'budget' : label;

  if (fr) {
    const spentOfBudget = `Vous avez dépensé ${money(figures.spent)} sur votre ${label} de ${money(figures.budget)}`;

    return {
      title: isExceeded
        ? `Vous avez dépassé votre ${subject}`
        : figures.threshold === 90
          ? `Vous approchez de votre ${subject}`
          : `${figures.threshold} % de votre ${subject} utilisé`,
      body: isExceeded
        ? `${spentOfBudget}, soit ${money(figures.spent - figures.budget)} de trop.`
        : `${spentOfBudget}. Il vous reste ${money(figures.budget - figures.spent)} ce mois-ci.`,
    };
  }

  const spentOfBudget = `You've spent ${money(figures.spent)} of your ${money(figures.budget)} ${label}`;

  return {
    title: isExceeded
      ? `You're over your ${subject}`
      : figures.threshold === 90
        ? `You're close to your ${subject}`
        : `${figures.threshold}% of your ${subject} used`,
    body: isExceeded
      ? `${spentOfBudget}, which is ${money(figures.spent - figures.budget)} over.`
      : `${spentOfBudget}. ${money(figures.budget - figures.spent)} left this month.`,
  };
}
