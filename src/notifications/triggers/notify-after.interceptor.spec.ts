import { Reflector } from '@nestjs/core';
import { lastValueFrom, of, throwError } from 'rxjs';

import { NotifyAfterInterceptor } from './notify-after.interceptor';

describe('NotifyAfterInterceptor', () => {
  const user = { id: 'user-id', lastTimeZone: 'Africa/Douala' };
  const reflector = { getAllAndOverride: jest.fn() };
  const usersService = { findByFirebaseUid: jest.fn() };
  const budgetAlerts = { check: jest.fn() };
  const savingsAlerts = { checkGoal: jest.fn(), checkStreak: jest.fn() };
  let interceptor: NotifyAfterInterceptor;

  const contextFor = (request: object) =>
    ({
      getHandler: () => 'handler',
      getClass: () => 'class',
      switchToHttp: () => ({ getRequest: () => request }),
    }) as any;

  const request = (extra: object = {}) => ({ user: { uid: 'firebase-uid' }, headers: {}, params: {}, ...extra });

  beforeEach(() => {
    jest.resetAllMocks();
    usersService.findByFirebaseUid.mockResolvedValue(user);
    interceptor = new NotifyAfterInterceptor(
      reflector as unknown as Reflector,
      usersService as any,
      budgetAlerts as any,
      savingsAlerts as any,
    );
  });

  it('leaves routes without @NotifyAfter alone', async () => {
    reflector.getAllAndOverride.mockReturnValue(undefined);

    await expect(lastValueFrom(interceptor.intercept(contextFor(request()), { handle: () => of('result') }))).resolves.toBe(
      'result',
    );
    expect(usersService.findByFirebaseUid).not.toHaveBeenCalled();
  });

  it("runs the budget check with the time zone the app sent, after the route succeeds, and returns the route's result", async () => {
    reflector.getAllAndOverride.mockReturnValue(['budget']);

    const result = await lastValueFrom(
      interceptor.intercept(contextFor(request({ headers: { 'x-timezone': 'America/New_York' } })), {
        handle: () => of({ id: 'expense-1' }),
      }),
    );

    expect(result).toEqual({ id: 'expense-1' });
    expect(budgetAlerts.check).toHaveBeenCalledWith(user, 'America/New_York');
    expect(savingsAlerts.checkGoal).not.toHaveBeenCalled();
  });

  it('falls back to the time zone saved for the user', async () => {
    reflector.getAllAndOverride.mockReturnValue(['budget']);

    await lastValueFrom(interceptor.intercept(contextFor(request()), { handle: () => of(null) }));

    expect(budgetAlerts.check).toHaveBeenCalledWith(user, 'Africa/Douala');
  });

  it('checks the goal in the route and the streak for savings routes', async () => {
    reflector.getAllAndOverride.mockReturnValue(['savings']);

    await lastValueFrom(
      interceptor.intercept(contextFor(request({ params: { id: 'goal-1' } })), { handle: () => of(null) }),
    );

    expect(savingsAlerts.checkGoal).toHaveBeenCalledWith(user, 'goal-1');
    expect(savingsAlerts.checkStreak).toHaveBeenCalledWith(user);
  });

  it('only checks the streak when the route has no goal id', async () => {
    reflector.getAllAndOverride.mockReturnValue(['savings']);

    await lastValueFrom(interceptor.intercept(contextFor(request()), { handle: () => of(null) }));

    expect(savingsAlerts.checkGoal).not.toHaveBeenCalled();
    expect(savingsAlerts.checkStreak).toHaveBeenCalledWith(user);
  });

  it("never fails the user's request when a check goes wrong", async () => {
    reflector.getAllAndOverride.mockReturnValue(['budget']);
    budgetAlerts.check.mockRejectedValue(new Error('database down'));

    await expect(
      lastValueFrom(interceptor.intercept(contextFor(request()), { handle: () => of('saved') })),
    ).resolves.toBe('saved');
  });

  it('does not run checks when the route itself fails', async () => {
    reflector.getAllAndOverride.mockReturnValue(['budget']);

    await expect(
      lastValueFrom(
        interceptor.intercept(contextFor(request()), { handle: () => throwError(() => new Error('invalid')) }),
      ),
    ).rejects.toThrow('invalid');
    expect(budgetAlerts.check).not.toHaveBeenCalled();
  });
});
