import { NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';

import { Income, IncomeRecurrenceType, IncomeSource } from './entities/income.entity';
import { IncomeService } from './income.service';

describe('IncomeService', () => {
  let service: IncomeService;
  const user = { id: 'user-id' } as any;
  const repository = { create: jest.fn(), save: jest.fn(), findOne: jest.fn(), delete: jest.fn() };

  beforeEach(async () => {
    jest.resetAllMocks();
    repository.create.mockImplementation((value) => value);
    repository.save.mockImplementation(async (value) => value);

    const module: TestingModule = await Test.createTestingModule({
      providers: [IncomeService, { provide: getRepositoryToken(Income), useValue: repository }],
    }).compile();

    service = module.get(IncomeService);
  });

  it('creates income owned by the user', async () => {
    const result = await service.createForUser(user, {
      amount: '100.00',
      currency: 'XAF',
      source: IncomeSource.FREELANCE,
      date: new Date('2026-12-01'),
      note: null,
      isRecurring: false,
      recurrenceType: IncomeRecurrenceType.WEEKLY,
    });

    expect(result).toEqual(expect.objectContaining({ userId: 'user-id', source: 'Freelance', recurrenceType: null }));
  });

  it('only finds income that belongs to the user', async () => {
    repository.findOne.mockResolvedValue(null);
    await expect(service.findOneForUser(user, 'income-id')).rejects.toBeInstanceOf(NotFoundException);
    expect(repository.findOne).toHaveBeenCalledWith({ where: { id: 'income-id', userId: 'user-id' } });
  });

  it('clears the recurrence type when recurring is turned off', async () => {
    repository.findOne.mockResolvedValue({ id: 'income-id', isRecurring: true, recurrenceType: 'Monthly' });

    const result = await service.updateForUser(user, 'income-id', { isRecurring: false });

    expect(result).toEqual(expect.objectContaining({ isRecurring: false, recurrenceType: null }));
  });

  it('404s when deleting income the user does not own', async () => {
    repository.delete.mockResolvedValue({ affected: 0 });
    await expect(service.deleteForUser(user, 'income-id')).rejects.toBeInstanceOf(NotFoundException);
  });
});
