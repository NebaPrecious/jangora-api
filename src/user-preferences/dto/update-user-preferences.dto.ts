import type { NotificationType } from '../../notifications/notification-types';

export class UpdateUserPreferencesDto {
  primaryGoals?: string[];
  preferredCurrency?: string;
  /** 'en' or 'fr'. */
  language?: string;
  incomeRange?: string | null;
  notificationPreferences?: string[];
  /** On/off per notification type; types left out keep their current value. */
  notificationSettings?: Partial<Record<NotificationType, boolean>>;
  onboardingCompleted?: boolean;
}
