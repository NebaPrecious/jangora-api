import { NotificationType } from '../notification-types';
import { SavingsAlertsService } from './savings-alerts.service';

describe('SavingsAlertsService', () => {
  const user = { id: 'user-id' } as any;
  const goalsRepository = { findOne: jest.fn() };
  const plansRepository = { findOne: jest.fn() };
  const notificationsService = { notify: jest.fn() };
  const userPreferencesService = { getLanguageForUser: jest.fn() };
  let service: SavingsAlertsService;

  beforeEach(() => {
    jest.resetAllMocks();
    userPreferencesService.getLanguageForUser.mockResolvedValue('en');
    service = new SavingsAlertsService(
      goalsRepository as any,
      plansRepository as any,
      notificationsService as any,
      userPreferencesService as any,
    );
  });

  describe('checkGoal', () => {
    it('congratulates once, keyed by the goal, when it is completed', async () => {
      goalsRepository.findOne.mockResolvedValue({
        id: 'goal-1',
        name: 'New phone',
        targetAmount: '150000.00',
        currency: 'XAF',
        isCompleted: true,
      });

      await service.checkGoal(user, 'goal-1');

      expect(goalsRepository.findOne).toHaveBeenCalledWith({ where: { id: 'goal-1', userId: 'user-id' } });
      expect(notificationsService.notify).toHaveBeenCalledWith(user, {
        type: NotificationType.GOAL_ACHIEVED,
        title: 'Goal achieved',
        body: 'You reached your "New phone" goal of 150,000 XAF. Well done!',
        route: '/savings/goals/goal-1',
        dedupeKey: 'goal:goal-1',
      });
    });

    it.each([[null], [{ id: 'goal-1', isCompleted: false }]])('stays quiet for %p', async (goal) => {
      goalsRepository.findOne.mockResolvedValue(goal);

      await service.checkGoal(user, 'goal-1');

      expect(notificationsService.notify).not.toHaveBeenCalled();
    });
  });

  describe('checkStreak', () => {
    it.each([3, 7, 14, 30, 60, 100])('celebrates a %s-day streak', async (days) => {
      plansRepository.findOne.mockResolvedValue({ currentStreak: days, lastSavedDate: '2026-12-08' });

      await service.checkStreak(user);

      expect(notificationsService.notify).toHaveBeenCalledWith(
        user,
        expect.objectContaining({ type: NotificationType.SAVINGS_STREAK, title: `${days}-day savings streak` }),
      );
    });

    it.each([0, 1, 2, 4, 8, 31, 101])('stays quiet at %s days', async (days) => {
      plansRepository.findOne.mockResolvedValue({ currentStreak: days, lastSavedDate: '2026-12-08' });

      await service.checkStreak(user);

      expect(notificationsService.notify).not.toHaveBeenCalled();
    });

    it('keys the message by when the streak began, so a later streak of the same length is celebrated again', async () => {
      plansRepository.findOne.mockResolvedValue({ currentStreak: 7, lastSavedDate: '2026-12-08' });

      await service.checkStreak(user);

      expect(notificationsService.notify).toHaveBeenCalledWith(
        user,
        expect.objectContaining({ dedupeKey: 'streak:7:2026-12-02' }),
      );
    });

    it('does nothing without a savings plan', async () => {
      plansRepository.findOne.mockResolvedValue(null);

      await service.checkStreak(user);

      expect(notificationsService.notify).not.toHaveBeenCalled();
    });
  });
});
