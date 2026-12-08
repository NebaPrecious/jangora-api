import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';

import { FirebaseAdminService } from '../firebase-admin/firebase-admin.service';
import { UsersService } from '../users/users.service';
import { IncomeRecurrenceType, IncomeSource } from './entities/income.entity';
import { IncomeController } from './income.controller';
import { IncomeService } from './income.service';

jest.mock('firebase-admin/auth', () => ({ getAuth: jest.fn() }));

describe('IncomeController', () => {
  let controller: IncomeController;
  const user = { id: 'user-id' };
  const usersService = { findByFirebaseUid: jest.fn() };
  const incomeService = {
    createForUser: jest.fn(),
    findForUser: jest.fn(),
    findOneForUser: jest.fn(),
    updateForUser: jest.fn(),
    deleteForUser: jest.fn(),
  };
  const request = { user: { uid: 'firebase-uid' } } as any;
  const id = '11111111-1111-4111-8111-111111111111';
  const validBody = {
    amount: '150000',
    currency: 'xaf',
    source: 'Salary',
    date: '2026-12-01T09:00:00.000Z',
    note: '  December salary ',
    isRecurring: true,
    recurrenceType: 'Monthly',
  };

  beforeEach(async () => {
    jest.resetAllMocks();
    usersService.findByFirebaseUid.mockResolvedValue(user);

    const module: TestingModule = await Test.createTestingModule({
      controllers: [IncomeController],
      providers: [
        { provide: UsersService, useValue: usersService },
        { provide: IncomeService, useValue: incomeService },
        { provide: FirebaseAdminService, useValue: { verifyIdToken: jest.fn() } },
      ],
    }).compile();

    controller = module.get(IncomeController);
  });

  it('creates income with cleaned-up values', async () => {
    await controller.createIncome(request, validBody);

    expect(incomeService.createForUser).toHaveBeenCalledWith(user, {
      amount: '150000.00',
      currency: 'XAF',
      source: IncomeSource.SALARY,
      date: new Date('2026-12-01T09:00:00.000Z'),
      note: 'December salary',
      isRecurring: true,
      recurrenceType: IncomeRecurrenceType.MONTHLY,
    });
  });

  it('drops the recurrence type when income is not recurring', async () => {
    await controller.createIncome(request, { ...validBody, isRecurring: false });
    expect(incomeService.createForUser.mock.calls[0][1].recurrenceType).toBeNull();
  });

  it.each([
    ['a zero amount', { amount: 0 }],
    ['an unknown source', { source: 'Lottery' }],
    ['a bad currency', { currency: 'francs' }],
    ['a bad date', { date: 'yesterday' }],
    ['a missing recurring flag', { isRecurring: undefined }],
    ['a recurring income without a type', { recurrenceType: undefined }],
    ['an unknown field', { userId: 'someone-else' }],
  ])('rejects %s', async (_label, change) => {
    await expect(controller.createIncome(request, { ...validBody, ...change })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(incomeService.createForUser).not.toHaveBeenCalled();
  });

  it('rejects an empty update', async () => {
    await expect(controller.updateIncome(request, id, {})).rejects.toBeInstanceOf(BadRequestException);
  });

  it('updates only the fields sent', async () => {
    await controller.updateIncome(request, id, { amount: 99 });
    expect(incomeService.updateForUser).toHaveBeenCalledWith(user, id, { amount: '99.00' });
  });

  it('validates list filters and caps the page size', async () => {
    await controller.getIncome(request, { source: 'Gift', limit: '500', search: '  bonus ' });
    expect(incomeService.findForUser).toHaveBeenCalledWith(user, {
      search: 'bonus',
      source: IncomeSource.GIFT,
      dateFrom: undefined,
      dateTo: undefined,
      page: 1,
      limit: 50,
    });
  });

  it('404s for an invalid id or an unsynchronized user', async () => {
    await expect(controller.getIncomeById(request, 'nope')).rejects.toBeInstanceOf(NotFoundException);
    usersService.findByFirebaseUid.mockResolvedValue(null);
    await expect(controller.getIncome(request, {})).rejects.toBeInstanceOf(NotFoundException);
  });

  it('deletes income and confirms', async () => {
    await expect(controller.deleteIncome(request, id)).resolves.toEqual({ message: 'Income deleted successfully.' });
    expect(incomeService.deleteForUser).toHaveBeenCalledWith(user, id);
  });
});
