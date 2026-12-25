import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';

import { FirebaseAuthGuard } from '../auth/firebase-auth.guard';
import { UsersService } from '../users/users.service';
import { SupportController } from './support.controller';
import { SupportService } from './support.service';

jest.mock('firebase-admin/auth', () => ({
  getAuth: jest.fn(),
}));

describe('SupportController', () => {
  const user = { id: 'user-id' };
  const request = { user: { uid: 'firebase-uid' } } as any;
  const supportService = { createFeedbackForUser: jest.fn() };
  const usersService = { findByFirebaseUid: jest.fn() };
  let controller: SupportController;

  const valid = { topic: 'idea', rating: 4, message: '  Please add dark mode  ', appVersion: '0.2', platform: 'android' };

  beforeEach(async () => {
    jest.resetAllMocks();
    usersService.findByFirebaseUid.mockResolvedValue(user);
    supportService.createFeedbackForUser.mockResolvedValue({ id: 'fb-1', receivedAt: '2026-12-25T10:00:00.000Z' });

    const module = await Test.createTestingModule({
      controllers: [SupportController],
      providers: [
        { provide: SupportService, useValue: supportService },
        { provide: UsersService, useValue: usersService },
      ],
    })
      .overrideGuard(FirebaseAuthGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get(SupportController);
  });

  it('stores trimmed feedback for the signed-in user and returns the receipt', async () => {
    await expect(controller.sendFeedback(request, valid)).resolves.toEqual({ id: 'fb-1', receivedAt: '2026-12-25T10:00:00.000Z' });

    expect(supportService.createFeedbackForUser).toHaveBeenCalledWith(user, {
      topic: 'idea',
      rating: 4,
      message: 'Please add dark mode',
      appVersion: '0.2',
      platform: 'android',
    });
  });

  it('allows no rating and missing device details', async () => {
    await controller.sendFeedback(request, { topic: 'problem', rating: null, message: 'It crashed on save' });

    expect(supportService.createFeedbackForUser).toHaveBeenCalledWith(user, {
      topic: 'problem',
      rating: null,
      message: 'It crashed on save',
      appVersion: 'unknown',
      platform: 'unknown',
    });
  });

  it.each([
    [{ ...valid, topic: 'complaint' }, 'Please choose what your feedback is about.'],
    [{ ...valid, rating: 0 }, 'Rating must be from 1 to 5 stars.'],
    [{ ...valid, rating: 6 }, 'Rating must be from 1 to 5 stars.'],
    [{ ...valid, rating: 3.5 }, 'Rating must be from 1 to 5 stars.'],
    [{ ...valid, message: ' hi  ' }, 'Please write a little more so we can help.'],
    [{ ...valid, message: 'x'.repeat(2001) }, 'Please keep your feedback under 2000 characters.'],
    [{ ...valid, platform: 7 }, 'Platform must be text.'],
    [{ ...valid, userId: 'someone-else' }, 'Unsupported feedback field was provided.'],
    [null, 'Please write your feedback before sending.'],
  ])('rejects %j', async (body, message) => {
    await expect(controller.sendFeedback(request, body)).rejects.toThrow(new BadRequestException(message));
    expect(supportService.createFeedbackForUser).not.toHaveBeenCalled();
  });

  it('404s when the user has not been synchronized', async () => {
    usersService.findByFirebaseUid.mockResolvedValue(null);

    await expect(controller.sendFeedback(request, valid)).rejects.toThrow(NotFoundException);
  });
});
