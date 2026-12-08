import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { FirebaseAdminService } from '../firebase-admin/firebase-admin.service';
import { UsersService } from '../users/users.service';
import { UserPreferencesController } from './user-preferences.controller';
import { UserPreferencesService } from './user-preferences.service';

jest.mock('firebase-admin/auth', () => ({
  getAuth: jest.fn(),
}));

describe('UserPreferencesController', () => {
  let controller: UserPreferencesController;
  const user = { id: 'user-id', firebaseUid: 'firebase-uid' };
  const usersService = {
    findByFirebaseUid: jest.fn(),
  };
  const userPreferencesService = {
    getForUser: jest.fn(),
    upsertForUser: jest.fn(),
  };

  beforeEach(async () => {
    usersService.findByFirebaseUid.mockReset();
    userPreferencesService.getForUser.mockReset();
    userPreferencesService.upsertForUser.mockReset();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [UserPreferencesController],
      providers: [
        { provide: UsersService, useValue: usersService },
        { provide: UserPreferencesService, useValue: userPreferencesService },
        { provide: FirebaseAdminService, useValue: { verifyIdToken: jest.fn() } },
      ],
    }).compile();

    controller = module.get<UserPreferencesController>(UserPreferencesController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('should return only the authenticated user preferences', async () => {
    const preferences = { preferredCurrency: 'XAF', user };
    usersService.findByFirebaseUid.mockResolvedValue(user);
    userPreferencesService.getForUser.mockResolvedValue(preferences);

    await expect(controller.getMyPreferences({ user: { uid: 'firebase-uid' } } as any)).resolves.toEqual({
      ...preferences,
      language: 'en',
      notificationSettings: expect.objectContaining({ budget_warning: true, weekly_digest: true }),
    });
    expect(usersService.findByFirebaseUid).toHaveBeenCalledWith('firebase-uid');
    expect(userPreferencesService.getForUser).toHaveBeenCalledWith(user);
  });

  it('should upsert preferences for the authenticated user', async () => {
    const preferences = { preferredCurrency: 'USD', user };
    usersService.findByFirebaseUid.mockResolvedValue(user);
    userPreferencesService.upsertForUser.mockResolvedValue(preferences);

    await expect(
      controller.updateMyPreferences({ user: { uid: 'firebase-uid' } } as any, {
        primaryGoals: ['Save More'],
        preferredCurrency: 'USD',
        incomeRange: null,
        notificationPreferences: [],
        onboardingCompleted: true,
      }),
    ).resolves.toEqual({ ...preferences, language: 'en', notificationSettings: expect.any(Object) });
    expect(userPreferencesService.upsertForUser).toHaveBeenCalledWith(user, {
      primaryGoals: ['Save More'],
      preferredCurrency: 'USD',
      language: undefined,
      incomeRange: null,
      notificationPreferences: [],
      notificationSettings: undefined,
      onboardingCompleted: true,
    });
  });

  it('should save a supported language and report it as a code, even for rows saved as "English"', async () => {
    usersService.findByFirebaseUid.mockResolvedValue(user);
    userPreferencesService.upsertForUser.mockResolvedValue({ user, language: 'fr' });
    userPreferencesService.getForUser.mockResolvedValue({ user, language: 'English' });

    await controller.updateMyPreferences({ user: { uid: 'firebase-uid' } } as any, { language: 'fr' });
    expect(userPreferencesService.upsertForUser).toHaveBeenCalledWith(user, expect.objectContaining({ language: 'fr' }));

    await expect(controller.getMyPreferences({ user: { uid: 'firebase-uid' } } as any)).resolves.toEqual(
      expect.objectContaining({ language: 'en' }),
    );
  });

  it.each(['de', 'French', '', 5])('should reject the unsupported language %p', async (language) => {
    usersService.findByFirebaseUid.mockResolvedValue(user);

    await expect(
      controller.updateMyPreferences({ user: { uid: 'firebase-uid' } } as any, { language } as any),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(userPreferencesService.upsertForUser).not.toHaveBeenCalled();
  });

  it('should accept notification switches for known types and pass them on', async () => {
    usersService.findByFirebaseUid.mockResolvedValue(user);
    userPreferencesService.upsertForUser.mockResolvedValue({ user });

    await controller.updateMyPreferences({ user: { uid: 'firebase-uid' } } as any, {
      notificationSettings: { weekly_digest: false, budget_warning: true },
    });

    expect(userPreferencesService.upsertForUser).toHaveBeenCalledWith(
      user,
      expect.objectContaining({ notificationSettings: { weekly_digest: false, budget_warning: true } }),
    );
  });

  it.each([
    ['an unknown type', { not_a_type: true }],
    ['a value that is not true or false', { weekly_digest: 'yes' }],
    ['a list instead of an object', ['weekly_digest']],
  ])('should reject notification switches with %s', async (_label, notificationSettings) => {
    usersService.findByFirebaseUid.mockResolvedValue(user);

    await expect(
      controller.updateMyPreferences({ user: { uid: 'firebase-uid' } } as any, { notificationSettings } as any),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(userPreferencesService.upsertForUser).not.toHaveBeenCalled();
  });

  it('should reject malformed preference payloads', async () => {
    usersService.findByFirebaseUid.mockResolvedValue(user);

    await expect(
      controller.updateMyPreferences({ user: { uid: 'firebase-uid' } } as any, {
        primaryGoals: 'Save More',
      } as any),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('should return 404 when the authenticated user is unsynchronized', async () => {
    usersService.findByFirebaseUid.mockResolvedValue(null);

    await expect(controller.getMyPreferences({ user: { uid: 'firebase-uid' } } as any)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
