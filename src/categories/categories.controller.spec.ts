import { BadRequestException, NotFoundException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Test, TestingModule } from '@nestjs/testing';

import { FirebaseAuthGuard } from '../auth/firebase-auth.guard';
import { FirebaseAdminService } from '../firebase-admin/firebase-admin.service';
import { UsersService } from '../users/users.service';
import { CategoriesController } from './categories.controller';
import { CategoriesService } from './categories.service';

jest.mock('firebase-admin/auth', () => ({ getAuth: jest.fn() }));

describe('CategoriesController', () => {
  let controller: CategoriesController;
  const user = { id: 'user-id' };
  const usersService = { findByFirebaseUid: jest.fn() };
  const categoriesService = { listForUser: jest.fn(), createForUser: jest.fn(), deleteForUser: jest.fn() };
  const request = { user: { uid: 'firebase-uid' } } as any;
  const id = '11111111-1111-4111-8111-111111111111';

  beforeEach(async () => {
    jest.resetAllMocks();
    usersService.findByFirebaseUid.mockResolvedValue(user);

    const module: TestingModule = await Test.createTestingModule({
      controllers: [CategoriesController],
      providers: [
        { provide: UsersService, useValue: usersService },
        { provide: CategoriesService, useValue: categoriesService },
        { provide: FirebaseAdminService, useValue: { verifyIdToken: jest.fn() } },
      ],
    }).compile();

    controller = module.get(CategoriesController);
  });

  it('is protected by the Firebase guard', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, CategoriesController)).toEqual([FirebaseAuthGuard]);
  });

  it("lists the authenticated user's categories", async () => {
    categoriesService.listForUser.mockResolvedValue([{ id, name: 'Church' }]);

    await expect(controller.getCategories(request)).resolves.toEqual([{ id, name: 'Church' }]);
    expect(usersService.findByFirebaseUid).toHaveBeenCalledWith('firebase-uid');
    expect(categoriesService.listForUser).toHaveBeenCalledWith(user);
  });

  it('creates a category from a cleaned name and icon', async () => {
    categoriesService.createForUser.mockResolvedValue({ id, name: 'School fees' });

    await controller.createCategory(request, { name: '  School   fees ', icon: 'school-outline' });

    expect(categoriesService.createForUser).toHaveBeenCalledWith(user, { name: 'School fees', icon: 'school-outline' });
  });

  it('accepts an optional colour', async () => {
    await controller.createCategory(request, { name: 'Gym', icon: 'fitness-outline', color: '#abcdef' });

    expect(categoriesService.createForUser).toHaveBeenCalledWith(user, { name: 'Gym', icon: 'fitness-outline', color: '#ABCDEF' });
  });

  it.each([
    [{ name: 'A', icon: 'gift-outline' }],
    [{ name: 'x'.repeat(25), icon: 'gift-outline' }],
    [{ name: 42, icon: 'gift-outline' }],
    [{ name: 'Gym\u0007', icon: 'gift-outline' }],
    [{ name: 'Gym', icon: 'Gift Outline' }],
    [{ name: 'Gym', icon: '<svg>' }],
    [{ name: 'Gym' }],
    [{ name: 'Gym', icon: 'gift-outline', color: 'red' }],
    [{ name: 'Gym', icon: 'gift-outline', userId: 'someone-else' }],
  ])('rejects %p', async (body) => {
    await expect(controller.createCategory(request, body as any)).rejects.toBeInstanceOf(BadRequestException);
    expect(categoriesService.createForUser).not.toHaveBeenCalled();
  });

  it('deletes by id for the authenticated user, 404 for a malformed id', async () => {
    categoriesService.deleteForUser.mockResolvedValue({ deleted: true });

    await expect(controller.deleteCategory(request, id)).resolves.toEqual({ deleted: true });
    expect(categoriesService.deleteForUser).toHaveBeenCalledWith(user, id);

    await expect(controller.deleteCategory(request, 'nope')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('404s when the user has not been synchronized', async () => {
    usersService.findByFirebaseUid.mockResolvedValue(null);

    await expect(controller.getCategories(request)).rejects.toBeInstanceOf(NotFoundException);
  });
});
