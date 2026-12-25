import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { FirebaseAdminService } from '../firebase-admin/firebase-admin.service';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

jest.mock('firebase-admin/auth', () => ({
  getAuth: jest.fn(),
}));

describe('UsersController', () => {
  let controller: UsersController;
  const usersService = {
    findByFirebaseUid: jest.fn(),
    updateUser: jest.fn(),
  };

  beforeEach(async () => {
    usersService.findByFirebaseUid.mockReset();
    usersService.updateUser.mockReset();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [UsersController],
      providers: [
        {
          provide: UsersService,
          useValue: usersService,
        },
        {
          provide: FirebaseAdminService,
          useValue: {
            verifyIdToken: jest.fn(),
          },
        },
      ],
    }).compile();

    controller = module.get<UsersController>(UsersController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('should return the authenticated PostgreSQL user', async () => {
    const user = { id: 'user-id', firebaseUid: 'firebase-uid' };
    usersService.findByFirebaseUid.mockResolvedValue(user);

    await expect(
      controller.getCurrentUser({ user: { uid: 'firebase-uid' } } as any),
    ).resolves.toEqual(user);
    expect(usersService.findByFirebaseUid).toHaveBeenCalledWith('firebase-uid');
  });

  it('should throw 404 when the authenticated user has not been synchronized', async () => {
    usersService.findByFirebaseUid.mockResolvedValue(null);

    await expect(
      controller.getCurrentUser({ user: { uid: 'firebase-uid' } } as any),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('should update only the authenticated user profile', async () => {
    const user = { id: 'user-id', firebaseUid: 'firebase-uid' };
    const updated = { ...user, firstName: 'Ada', lastName: 'Lovelace' };
    usersService.findByFirebaseUid.mockResolvedValue(user);
    usersService.updateUser.mockResolvedValue(updated);

    await expect(
      controller.updateCurrentUser({ user: { uid: 'firebase-uid' } } as any, {
        firstName: 'Ada',
        lastName: 'Lovelace',
        email: 'bad@example.com',
      } as any),
    ).rejects.toThrow();

    await expect(
      controller.updateCurrentUser({ user: { uid: 'firebase-uid' } } as any, {
        firstName: 'Ada',
        lastName: 'Lovelace',
      }),
    ).resolves.toEqual(updated);
    expect(usersService.updateUser).toHaveBeenCalledWith(user, {
      firstName: 'Ada',
      lastName: 'Lovelace',
      profileImageUrl: undefined,
    });
  });

  describe('profile photo', () => {
    const request = { user: { uid: 'firebase-uid' } } as any;
    const user = { id: 'user-id', firebaseUid: 'firebase-uid', profileImageUrl: null };
    const photo = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]).toString('base64')}`;

    beforeEach(() => {
      usersService.findByFirebaseUid.mockResolvedValue(user);
      usersService.updateUser.mockImplementation(async (target, input) => ({ ...target, ...input }));
    });

    it('stores the photo on the authenticated user and returns the user', async () => {
      await expect(controller.uploadPhoto(request, { image: photo })).resolves.toEqual({ ...user, profileImageUrl: photo });
      expect(usersService.updateUser).toHaveBeenCalledWith(user, { profileImageUrl: photo });
    });

    it('rejects an invalid photo or extra fields without saving', async () => {
      await expect(controller.uploadPhoto(request, { image: 'data:image/gif;base64,R0lGODlh' })).rejects.toThrow(BadRequestException);
      await expect(controller.uploadPhoto(request, { image: photo, userId: 'other' })).rejects.toThrow(
        'Unsupported profile photo field was provided.',
      );
      await expect(controller.uploadPhoto(request, null)).rejects.toThrow(BadRequestException);
      expect(usersService.updateUser).not.toHaveBeenCalled();
    });

    it('removes the photo', async () => {
      await expect(controller.removePhoto(request)).resolves.toEqual({ ...user, profileImageUrl: null });
      expect(usersService.updateUser).toHaveBeenCalledWith(user, { profileImageUrl: null });
    });

    it('404s when the user has not been synchronized', async () => {
      usersService.findByFirebaseUid.mockResolvedValue(null);

      await expect(controller.uploadPhoto(request, { image: photo })).rejects.toThrow(NotFoundException);
      await expect(controller.removePhoto(request)).rejects.toThrow(NotFoundException);
    });
  });
});
