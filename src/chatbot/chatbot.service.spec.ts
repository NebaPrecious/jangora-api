import { NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';

import { BudgetService } from '../budget/budget.service';
import { ExpensesService } from '../expenses/expenses.service';
import { SavingsService } from '../savings/savings.service';
import { ChatbotService } from './chatbot.service';
import { ChatMessage, ChatMessageRole } from './entities/chat-message.entity';
import { ChatSession } from './entities/chat-session.entity';
import { ANTHROPIC_CLIENT } from './anthropic-client.provider';

describe('ChatbotService', () => {
  let service: ChatbotService;
  const user = { id: 'user-id', email: 'user@example.com' } as any;

  const sessionsRepository = createRepositoryMock();
  const messagesRepository = createRepositoryMock();

  const expensesService = { getSummaryForUser: jest.fn() };
  const savingsService = { getSummaryForUser: jest.fn() };
  const budgetService = { getEvaluationForUser: jest.fn() };
  const configService = { get: jest.fn() };
  const anthropic = { messages: { create: jest.fn() } };

  beforeEach(async () => {
    jest.resetAllMocks();
    configService.get.mockReturnValue('claude-haiku-4-5-20251001');
    expensesService.getSummaryForUser.mockResolvedValue({
      totalSpentThisMonth: 1500,
      transactionCountThisMonth: 3,
      spendingByCategory: [{ category: 'Food', total: 1000 }],
      previousMonthTotal: 0,
      monthOverMonthChange: 1500,
    });
    savingsService.getSummaryForUser.mockResolvedValue({
      totalSaved: 5000,
      activeGoals: 1,
      completedGoals: 0,
      goalCompletionRate: 0,
      recentSavings: [],
      savingsOverTime: [],
      plan: null,
    });
    budgetService.getEvaluationForUser.mockResolvedValue({
      month: 7,
      year: 2026,
      currency: 'XAF',
      totalBudget: 2000,
      totalSpent: 1500,
      totalRemaining: 500,
      percentUsed: 75,
      status: 'warning',
      categories: [],
      suggestions: [],
    });

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ChatbotService,
        { provide: getRepositoryToken(ChatSession), useValue: sessionsRepository },
        { provide: getRepositoryToken(ChatMessage), useValue: messagesRepository },
        { provide: ExpensesService, useValue: expensesService },
        { provide: SavingsService, useValue: savingsService },
        { provide: BudgetService, useValue: budgetService },
        { provide: ConfigService, useValue: configService },
        { provide: ANTHROPIC_CLIENT, useValue: anthropic },
      ],
    }).compile();

    service = module.get<ChatbotService>(ChatbotService);
  });

  it('creates a new session with a greeting message from the bot', async () => {
    const session = { id: 'session-id', userId: user.id, title: 'New chat' };
    const greeting = { id: 'greeting-id', role: ChatMessageRole.BOT, sessionId: session.id, userId: user.id };
    sessionsRepository.create.mockReturnValue(session);
    sessionsRepository.save.mockResolvedValue(session);
    messagesRepository.create.mockImplementation((value: any) => value);
    messagesRepository.save.mockResolvedValue(greeting);

    await expect(service.createSessionForUser(user)).resolves.toEqual({ session, messages: [greeting] });

    expect(messagesRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({ role: ChatMessageRole.BOT, sessionId: session.id, userId: user.id }),
    );
  });

  it('lists only the sessions belonging to the user, newest first', async () => {
    sessionsRepository.find.mockResolvedValue([{ id: 'a' }, { id: 'b' }]);

    await expect(service.listSessionsForUser(user)).resolves.toEqual([{ id: 'a' }, { id: 'b' }]);
    expect(sessionsRepository.find).toHaveBeenCalledWith({
      where: { userId: user.id },
      order: { updatedAt: 'DESC' },
    });
  });

  it('throws 404 when reading a session that does not belong to the user', async () => {
    sessionsRepository.findOne.mockResolvedValue(null);

    await expect(service.getSessionForUser(user, 'session-id')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('deletes a session scoped to the user and 404s if nothing was affected', async () => {
    sessionsRepository.delete.mockResolvedValue({ affected: 1 });
    await expect(service.deleteSessionForUser(user, 'session-id')).resolves.toBeUndefined();
    expect(sessionsRepository.delete).toHaveBeenCalledWith({ id: 'session-id', userId: user.id });

    sessionsRepository.delete.mockResolvedValue({ affected: 0 });
    await expect(service.deleteSessionForUser(user, 'session-id')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('sends a message, titles a fresh chat from it, and returns the AI reply', async () => {
    const session = { id: 'session-id', userId: user.id, title: 'New chat' };
    sessionsRepository.findOne.mockResolvedValue(session);
    sessionsRepository.save.mockResolvedValue(session);
    messagesRepository.create.mockImplementation((value: any) => value);
    messagesRepository.save.mockImplementation(async (value: any) => ({ id: 'msg-id', ...value }));
    messagesRepository.find.mockResolvedValue([]);
    anthropic.messages.create.mockResolvedValue({
      content: [{ type: 'text', text: 'You spent 1500 on Food so far this month.' }],
    });

    const result = await service.sendMessageForUser(user, 'session-id', 'How much did I spend this month?');

    expect(result.message).toEqual(
      expect.objectContaining({ role: ChatMessageRole.BOT, content: 'You spent 1500 on Food so far this month.' }),
    );
    expect(result.session.title).toBe('How much did I spend this month?');
    expect(session.title).toBe('How much did I spend this month?');

    const anthropicArgs = anthropic.messages.create.mock.calls[0][0];
    expect(anthropicArgs.system).toContain('1500');
    expect(anthropicArgs.messages).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ role: 'system' })]),
    );
  });

  it('falls back to a friendly message when the Anthropic request fails', async () => {
    const session = { id: 'session-id', userId: user.id, title: 'Existing chat' };
    sessionsRepository.findOne.mockResolvedValue(session);
    sessionsRepository.save.mockResolvedValue(session);
    messagesRepository.create.mockImplementation((value: any) => value);
    messagesRepository.save.mockImplementation(async (value: any) => ({ id: 'msg-id', ...value }));
    messagesRepository.find.mockResolvedValue([]);
    anthropic.messages.create.mockRejectedValue(new Error('network down'));

    const result = await service.sendMessageForUser(user, 'session-id', 'Hello');

    expect(result.message.role).toBe(ChatMessageRole.BOT);
    expect(result.message.content).toContain('trouble reaching');
  });

  it('does not overwrite the title once a chat already has one', async () => {
    const session = { id: 'session-id', userId: user.id, title: 'Existing chat' };
    sessionsRepository.findOne.mockResolvedValue(session);
    sessionsRepository.save.mockResolvedValue(session);
    messagesRepository.create.mockImplementation((value: any) => value);
    messagesRepository.save.mockImplementation(async (value: any) => ({ id: 'msg-id', ...value }));
    messagesRepository.find.mockResolvedValue([]);
    anthropic.messages.create.mockResolvedValue({ content: [{ type: 'text', text: 'Sure thing.' }] });

    await service.sendMessageForUser(user, 'session-id', 'A second question');

    expect(session.title).toBe('Existing chat');
  });
});

function createRepositoryMock() {
  return {
    create: jest.fn(),
    save: jest.fn(),
    find: jest.fn(),
    findOne: jest.fn(),
    delete: jest.fn(),
  };
}
