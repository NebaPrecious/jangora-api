import { SupportService } from './support.service';

describe('SupportService', () => {
  it('saves the feedback with the user id and returns its id and time', async () => {
    const createdAt = new Date('2026-12-25T10:00:00Z');
    const repository = {
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => ({ ...value, id: 'fb-1', createdAt })),
    };
    const service = new SupportService(repository as any);
    const input = { topic: 'praise' as const, rating: 5, message: 'Love it!', appVersion: '0.2', platform: 'ios' };

    await expect(service.createFeedbackForUser({ id: 'user-id' } as any, input)).resolves.toEqual({
      id: 'fb-1',
      receivedAt: '2026-12-25T10:00:00.000Z',
    });
    expect(repository.create).toHaveBeenCalledWith({ userId: 'user-id', ...input });
  });
});
