import { NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

import { DailySavings } from './entities/daily-savings.entity';
import { DailySavingsPlan } from './entities/daily-savings-plan.entity';
import { SavingsGoal } from './entities/savings-goal.entity';
import { SavingsService } from './savings.service';

describe('SavingsService', () => {
  let service: SavingsService;
  const user = { id: 'user-id' } as any;
  const goalsRepository = createRepositoryMock();
  const entriesRepository = createRepositoryMock();
  const plansRepository = createRepositoryMock();
  const dataSource = {
    transaction: jest.fn(),
  };

  beforeEach(async () => {
    jest.resetAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SavingsService,
        { provide: getRepositoryToken(SavingsGoal), useValue: goalsRepository },
        { provide: getRepositoryToken(DailySavings), useValue: entriesRepository },
        { provide: getRepositoryToken(DailySavingsPlan), useValue: plansRepository },
        { provide: DataSource, useValue: dataSource },
      ],
    }).compile();

    service = module.get<SavingsService>(SavingsService);
  });

  it('creates a goal for the authenticated user', async () => {
    const created = { userId: user.id, name: 'Emergency fund' };
    goalsRepository.create.mockReturnValue(created);
    goalsRepository.save.mockResolvedValue(created);

    await expect(
      service.createGoalForUser(user, {
        name: 'Emergency fund',
        targetAmount: '100000.00',
        currency: 'XAF',
        targetDate: null,
      }),
    ).resolves.toEqual(created);

    expect(goalsRepository.create).toHaveBeenCalledWith(expect.objectContaining({ user, userId: user.id }));
  });

  it('lists and finds only user-owned goals', async () => {
    goalsRepository.find.mockResolvedValue([{ id: 'goal-id', userId: user.id }]);
    goalsRepository.findOne.mockResolvedValue({ id: 'goal-id', userId: user.id });

    await expect(service.findGoalsForUser(user)).resolves.toEqual([{ id: 'goal-id', userId: user.id }]);
    await expect(service.findGoalForUser(user, 'goal-id')).resolves.toEqual({ id: 'goal-id', userId: user.id });

    expect(goalsRepository.find).toHaveBeenCalledWith({
      where: { userId: user.id },
      order: { isCompleted: 'ASC', createdAt: 'DESC' },
    });
    expect(goalsRepository.findOne).toHaveBeenCalledWith({ where: { id: 'goal-id', userId: user.id } });
  });

  it('returns 404 for another user goal', async () => {
    goalsRepository.findOne.mockResolvedValue(null);

    await expect(service.findGoalForUser(user, 'goal-id')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('updates goal completion when current amount reaches target', async () => {
    goalsRepository.findOne.mockResolvedValue({
      id: 'goal-id',
      userId: user.id,
      currentAmount: '90.00',
      targetAmount: '100.00',
      isCompleted: false,
    });
    goalsRepository.save.mockImplementation(async (value) => value);

    await expect(service.updateGoalForUser(user, 'goal-id', { currentAmount: '100.00' })).resolves.toEqual(
      expect.objectContaining({ currentAmount: '100.00', isCompleted: true }),
    );
  });

  it('adds deposits atomically and completes the goal at target', async () => {
    const goal = { id: 'goal-id', userId: user.id, currentAmount: '80.00', targetAmount: '100.00', isCompleted: false };
    const entry = { id: 'entry-id', goalId: goal.id, amount: '20.00' };
    const managerGoals = createRepositoryMock();
    const managerEntries = createRepositoryMock();
    const managerPlans = createRepositoryMock();

    managerGoals.findOne.mockResolvedValue(goal);
    managerEntries.create.mockReturnValue(entry);
    managerEntries.save.mockResolvedValue(entry);
    managerGoals.save.mockImplementation(async (value) => value);
    managerPlans.findOne.mockResolvedValue(null);
    dataSource.transaction.mockImplementation(async (callback) =>
      callback({
        getRepository: (entity: unknown) => {
          if (entity === SavingsGoal) return managerGoals;
          if (entity === DailySavings) return managerEntries;
          return managerPlans;
        },
      }),
    );

    await expect(
      service.addDepositForUser(user, 'goal-id', {
        amount: '20.00',
        currency: 'XAF',
        date: '2026-07-22',
        note: null,
      }),
    ).resolves.toEqual({ goal: expect.objectContaining({ currentAmount: '100.00', isCompleted: true }), entry });

    expect(managerGoals.findOne).toHaveBeenCalledWith({
      where: { id: 'goal-id', userId: user.id },
      lock: { mode: 'pessimistic_write' },
    });
    expect(managerEntries.save).toHaveBeenCalledTimes(1);
  });

  it('returns 404 when depositing into another user goal', async () => {
    const managerGoals = createRepositoryMock();
    managerGoals.findOne.mockResolvedValue(null);
    dataSource.transaction.mockImplementation(async (callback) =>
      callback({
        getRepository: () => managerGoals,
      }),
    );

    await expect(
      service.addDepositForUser(user, 'goal-id', {
        amount: '10.00',
        currency: 'XAF',
        date: '2026-07-22',
        note: null,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('calculates savings summary from real goals and entries', async () => {
    goalsRepository.find.mockResolvedValue([
      { id: 'one', currentAmount: '100.00', isCompleted: true },
      { id: 'two', currentAmount: '50.50', isCompleted: false },
    ]);
    entriesRepository.find.mockResolvedValue([{ id: 'entry-id', amount: '50.50' }]);
    entriesRepository.createQueryBuilder.mockReturnValue({
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      groupBy: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      getRawMany: jest.fn().mockResolvedValue([{ date: '2026-07-22', total: '175.50' }]),
      getRawOne: jest.fn(),
    }).mockReturnValueOnce({
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      groupBy: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      getRawMany: jest.fn().mockResolvedValue([{ date: '2026-07-22', total: '175.50' }]),
    }).mockReturnValueOnce({
      select: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getRawOne: jest.fn().mockResolvedValue({ total: '25.00' }),
    });
    plansRepository.findOne.mockResolvedValue({ isEnabled: true });

    await expect(service.getSummaryForUser(user)).resolves.toEqual({
      totalSaved: 175.5,
      activeGoals: 1,
      completedGoals: 1,
      goalCompletionRate: 50,
      recentSavings: [{ id: 'entry-id', amount: '50.50' }],
      savingsOverTime: [{ date: '2026-07-22', total: 175.5 }],
      plan: { isEnabled: true },
    });
  });

  it('deletes only user-owned goals', async () => {
    goalsRepository.delete.mockResolvedValue({ affected: 1 });

    await expect(service.deleteGoalForUser(user, 'goal-id')).resolves.toBeUndefined();
    expect(goalsRepository.delete).toHaveBeenCalledWith({ id: 'goal-id', userId: user.id });
  });

  it('returns 404 when deleting another user goal', async () => {
    goalsRepository.delete.mockResolvedValue({ affected: 0 });

    await expect(service.deleteGoalForUser(user, 'goal-id')).rejects.toBeInstanceOf(NotFoundException);
  });
});

function createRepositoryMock() {
  return {
    create: jest.fn(),
    save: jest.fn(),
    find: jest.fn(),
    findOne: jest.fn(),
    delete: jest.fn(),
    createQueryBuilder: jest.fn(),
  };
}
