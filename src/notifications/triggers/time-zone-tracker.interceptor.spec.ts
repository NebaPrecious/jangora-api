import { of } from 'rxjs';

import { TimeZoneTrackerInterceptor } from './time-zone-tracker.interceptor';

describe('TimeZoneTrackerInterceptor', () => {
  const usersRepository = { update: jest.fn() };
  let interceptor: TimeZoneTrackerInterceptor;

  const run = async (request: object) => {
    const context = { switchToHttp: () => ({ getRequest: () => request }) } as any;
    await interceptor.intercept(context, { handle: () => of(null) }).toPromise();
    await new Promise((resolve) => setImmediate(resolve));
  };

  beforeEach(() => {
    jest.resetAllMocks();
    usersRepository.update.mockResolvedValue({});
    interceptor = new TimeZoneTrackerInterceptor(usersRepository as any);
  });

  it("saves the signed-in user's time zone", async () => {
    await run({ user: { uid: 'firebase-uid' }, headers: { 'x-timezone': 'Africa/Douala' } });

    expect(usersRepository.update).toHaveBeenCalledWith({ firebaseUid: 'firebase-uid' }, { lastTimeZone: 'Africa/Douala' });
  });

  it('only writes again when the time zone changes', async () => {
    const request = (zone: string) => ({ user: { uid: 'firebase-uid' }, headers: { 'x-timezone': zone } });

    await run(request('Africa/Douala'));
    await run(request('Africa/Douala'));
    await run(request('Europe/Paris'));

    expect(usersRepository.update).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['nobody is signed in', { headers: { 'x-timezone': 'Africa/Douala' } }],
    ['no time zone was sent', { user: { uid: 'firebase-uid' }, headers: {} }],
    ['the time zone is not real', { user: { uid: 'firebase-uid' }, headers: { 'x-timezone': 'Mars/Base' } }],
  ])('saves nothing when %s', async (_label, request) => {
    await run(request);

    expect(usersRepository.update).not.toHaveBeenCalled();
  });

  it("does not fail the request when saving fails, and tries again next time", async () => {
    usersRepository.update.mockRejectedValueOnce(new Error('db down'));
    const request = { user: { uid: 'firebase-uid' }, headers: { 'x-timezone': 'Africa/Douala' } };

    await run(request);
    await run(request);

    expect(usersRepository.update).toHaveBeenCalledTimes(2);
  });
});
