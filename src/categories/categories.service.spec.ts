import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';

import { CategoriesService, CUSTOM_CATEGORY_COLORS, MAX_CUSTOM_CATEGORIES } from './categories.service';

describe('CategoriesService', () => {
  const user = { id: 'user-id' } as any;
  const createdAt = new Date('2026-12-25T09:00:00.000Z');
  const repository = {
    find: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    delete: jest.fn(),
  };
  let service: CategoriesService;

  const row = (name: string, color = CUSTOM_CATEGORY_COLORS[0]) => ({
    id: `id-${name}`,
    userId: user.id,
    name,
    nameKey: name.toLowerCase(),
    icon: 'school-outline',
    color,
    createdAt,
  });

  beforeEach(() => {
    jest.resetAllMocks();
    repository.find.mockResolvedValue([]);
    repository.create.mockImplementation((value) => value);
    repository.save.mockImplementation(async (value) => ({ id: 'new-id', createdAt, ...value }));
    service = new CategoriesService(repository as any);
  });

  it("lists only the user's categories, oldest first, without internal fields", async () => {
    repository.find.mockResolvedValue([row('School fees')]);

    await expect(service.listForUser(user)).resolves.toEqual([
      { id: 'id-School fees', name: 'School fees', icon: 'school-outline', color: '#2A9D8F', createdAt },
    ]);
    expect(repository.find).toHaveBeenCalledWith({ where: { userId: user.id }, order: { createdAt: 'ASC' } });
  });

  describe('creating', () => {
    it('creates a category with the next unused palette colour', async () => {
      repository.find.mockResolvedValue([row('Church', '#2A9D8F')]);

      await expect(service.createForUser(user, { name: 'School fees', icon: 'school-outline' })).resolves.toEqual({
        id: 'new-id',
        name: 'School fees',
        icon: 'school-outline',
        color: '#C77DFF',
        createdAt,
      });
      expect(repository.create).toHaveBeenCalledWith(
        expect.objectContaining({ userId: user.id, name: 'School fees', nameKey: 'school fees' }),
      );
    });

    it('keeps a colour the app sent', async () => {
      await service.createForUser(user, { name: 'Gym', icon: 'fitness-outline', color: '#123456' });
      expect(repository.create).toHaveBeenCalledWith(expect.objectContaining({ color: '#123456' }));
    });

    it.each([['church'], ['HEALTH'], ['Food & drinks'], ['Food']])('rejects %p as a duplicate (409)', async (name) => {
      repository.find.mockResolvedValue([row('Church')]);

      await expect(service.createForUser(user, { name, icon: 'heart-outline' })).rejects.toBeInstanceOf(ConflictException);
      expect(repository.save).not.toHaveBeenCalled();
    });

    it('turns a unique-index race into a 409', async () => {
      repository.save.mockRejectedValue(new QueryFailedError('INSERT', [], Object.assign(new Error('dup'), { code: '23505' })));

      await expect(service.createForUser(user, { name: 'Church', icon: 'heart-outline' })).rejects.toBeInstanceOf(ConflictException);
    });

    it('caps how many categories a user can have', async () => {
      repository.find.mockResolvedValue(Array.from({ length: MAX_CUSTOM_CATEGORIES }, (_, index) => row(`Cat ${index}`)));

      await expect(service.createForUser(user, { name: 'One more', icon: 'gift-outline' })).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });
  });

  describe('deleting', () => {
    it("deletes only the user's own category", async () => {
      repository.delete.mockResolvedValue({ affected: 1 });

      await expect(service.deleteForUser(user, 'cat-id')).resolves.toEqual({ deleted: true });
      expect(repository.delete).toHaveBeenCalledWith({ id: 'cat-id', userId: user.id });
    });

    it("404s for someone else's or a missing category", async () => {
      repository.delete.mockResolvedValue({ affected: 0 });

      await expect(service.deleteForUser(user, 'cat-id')).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('resolving a category sent by the app', () => {
    it('gives the stored name for built-in, old and custom names, ignoring case', async () => {
      repository.find.mockResolvedValue([row('School fees')]);
      const resolve = await service.resolverForUser(user);

      expect(resolve('vehicle')).toBe('Vehicle');
      expect(resolve('Entertainment')).toBe('Life & Entertainment');
      expect(resolve(' school   FEES ')).toBe('School fees');
    });

    it('rejects anything else with a 400', async () => {
      const resolve = await service.resolverForUser(user);

      for (const value of ['Church', '', '   ', 12, null, undefined, {}, 'x'.repeat(41)]) {
        expect(() => resolve(value)).toThrow(BadRequestException);
      }
    });

    it('does not load custom categories for a built-in name', async () => {
      await expect(service.resolveForUser(user, 'health')).resolves.toBe('Health');
      expect(repository.find).not.toHaveBeenCalled();

      repository.find.mockResolvedValue([row('Church')]);
      await expect(service.resolveForUser(user, 'CHURCH')).resolves.toBe('Church');
    });
  });
});
