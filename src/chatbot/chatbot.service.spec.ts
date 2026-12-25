import { NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';

import { BalanceService } from '../balance/balance.service';
import { BudgetService } from '../budget/budget.service';
import { ExpensesService } from '../expenses/expenses.service';
import { SavingsService } from '../savings/savings.service';
import { ChatbotService } from './chatbot.service';
import { ChatMessage, ChatMessageRole } from './entities/chat-message.entity';
import { ChatSession } from './entities/chat-session.entity';
import { ANTHROPIC_CLIENT } from './anthropic-client.provider';
import { UserPreferencesService } from '../user-preferences/user-preferences.service';
import { FinancialContextService } from './financial-context.service';

describe('ChatbotService', () => {
  let service: ChatbotService;
  const user = { id: 'user-id', email: 'user@example.com' } as any;

  const sessionsRepository = createRepositoryMock();
  const messagesRepository = createRepositoryMock();

  const expensesService = { getSummaryForUser: jest.fn(), createForUser: jest.fn() };
  const balanceService = { getOverviewForUser: jest.fn() };
  const userPreferencesService = { getLanguageForUser: jest.fn() };
  const savingsService = { getSummaryForUser: jest.fn() };
  const budgetService = { getEvaluationForUser: jest.fn() };
  const configService = { get: jest.fn() };
  const anthropic = { messages: { create: jest.fn() } };

  beforeEach(async () => {
    jest.resetAllMocks();
    userPreferencesService.getLanguageForUser.mockResolvedValue('en');
    // The receipt save runs inside a transaction; route it back to the repository mock.
    const manager = {
      transaction: jest.fn((work: (m: unknown) => unknown) => work(manager)),
      findOne: jest.fn((_entity: unknown, options: unknown) => messagesRepository.findOne(options)),
      save: jest.fn((value: unknown) => messagesRepository.save(value)),
    };
    (messagesRepository as any).manager = manager;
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
    balanceService.getOverviewForUser.mockResolvedValue({
      preferredCurrency: 'XAF',
      balances: [
        {
          currency: 'XAF',
          income: 10000,
          expenses: 1500,
          savings: 5000,
          available: 3500,
          incomeThisMonth: 10000,
          expensesThisMonth: 1500,
        },
      ],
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
        FinancialContextService,
        { provide: BalanceService, useValue: balanceService },
        { provide: UserPreferencesService, useValue: userPreferencesService },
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

  it('greets, replies and apologises in French for a French user', async () => {
    userPreferencesService.getLanguageForUser.mockResolvedValue('fr');
    const session = { id: 'session-id', userId: user.id, title: 'New chat' };
    sessionsRepository.create.mockReturnValue(session);
    sessionsRepository.findOne.mockResolvedValue(session);
    sessionsRepository.save.mockResolvedValue(session);
    messagesRepository.create.mockImplementation((value: any) => value);
    messagesRepository.save.mockImplementation(async (value: any) => ({ id: 'msg-id', ...value }));
    messagesRepository.find.mockResolvedValue([]);

    const created = await service.createSessionForUser(user);
    expect(created.messages[0].content).toContain('assistant IA Jangora');

    anthropic.messages.create.mockResolvedValue({ content: [{ type: 'text', text: 'Bien sûr.' }] });
    await service.sendMessageForUser(user, 'session-id', 'Bonjour');
    expect(anthropic.messages.create.mock.calls[0][0].system).toContain('Always write your reply in French');

    anthropic.messages.create.mockRejectedValue(new Error('down'));
    const failed = await service.sendMessageForUser(user, 'session-id', 'Encore');
    expect(failed.message.content).toContain('réessayer');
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
  it('starts the history sent to Claude with a user message, dropping the bot greeting', async () => {
    const session = { id: 'session-id', userId: user.id, title: 'Existing chat' };
    sessionsRepository.findOne.mockResolvedValue(session);
    sessionsRepository.save.mockResolvedValue(session);
    messagesRepository.create.mockImplementation((value: any) => value);
    messagesRepository.save.mockImplementation(async (value: any) => ({ id: 'msg-id', ...value }));
    // find() returns newest first
    messagesRepository.find.mockResolvedValue([
      { role: ChatMessageRole.USER, content: 'How am I doing?' },
      { role: ChatMessageRole.BOT, content: "Hi, I'm your Jangora AI assistant." },
    ]);
    anthropic.messages.create.mockResolvedValue({ content: [{ type: 'text', text: 'Pretty well.' }] });

    await service.sendMessageForUser(user, 'session-id', 'How am I doing?');

    const { messages } = anthropic.messages.create.mock.calls[0][0];
    expect(messages).toEqual([{ role: 'user', content: 'How am I doing?' }]);
  });

  it('includes the balance in the context Claude sees', async () => {
    const session = { id: 'session-id', userId: user.id, title: 'Existing chat' };
    sessionsRepository.findOne.mockResolvedValue(session);
    sessionsRepository.save.mockResolvedValue(session);
    messagesRepository.create.mockImplementation((value: any) => value);
    messagesRepository.save.mockImplementation(async (value: any) => ({ id: 'msg-id', ...value }));
    messagesRepository.find.mockResolvedValue([]);
    anthropic.messages.create.mockResolvedValue({ content: [{ type: 'text', text: 'Ok.' }] });

    await service.sendMessageForUser(user, 'session-id', 'Balance?');

    expect(anthropic.messages.create.mock.calls[0][0].system).toContain('available 3500');
  });

  describe('receipts', () => {
    const image = { buffer: Buffer.from('fake-image'), mimetype: 'image/jpeg' as const };

    beforeEach(() => {
      const session = { id: 'session-id', userId: user.id, title: 'New chat' };
      sessionsRepository.findOne.mockResolvedValue(session);
      sessionsRepository.save.mockImplementation(async (value: any) => value);
      messagesRepository.create.mockImplementation((value: any) => value);
      messagesRepository.save.mockImplementation(async (value: any) => ({ id: 'msg-id', ...value }));
    });

    it('reads a receipt and stores the details on the bot message for the user to confirm', async () => {
      anthropic.messages.create.mockResolvedValue({
        content: [
          {
            type: 'tool_use',
            name: 'record_receipt',
            input: {
              is_receipt: true,
              amount: 4500,
              currency: 'xaf',
              category: 'Food & Drinks',
              date: '2026-12-07',
              merchant: 'Super U Bastos',
            },
          },
        ],
      });

      const result = await service.scanReceiptForUser(user, 'session-id', image, 'XAF');

      expect(result.userMessage.content).toBe('Sent a receipt photo');
      expect(result.message.role).toBe(ChatMessageRole.BOT);
      expect(result.message.receipt).toEqual({
        amount: '4500.00',
        currency: 'XAF',
        category: 'Food & Drinks',
        date: '2026-12-07',
        note: 'Super U Bastos',
      });
      expect(result.session.title).toBe('Receipt');
      expect(expensesService.createForUser).not.toHaveBeenCalled();

      const args = anthropic.messages.create.mock.calls[0][0];
      expect(args.messages[0].content[0]).toEqual(
        expect.objectContaining({ type: 'image', source: expect.objectContaining({ media_type: 'image/jpeg' }) }),
      );
      expect(args.tool_choice).toEqual({ type: 'auto' });
      // The model picks from the built-in categories only.
      expect(args.tools[0].input_schema.properties.category.enum).toEqual([
        'Food & Drinks',
        'Shopping',
        'Housing',
        'Vehicle',
        'Transportation',
        'Life & Entertainment',
        'Communication',
        'Investments',
        'Financial expenses',
        'Health',
        'Other',
      ]);
      expect(args).not.toHaveProperty('temperature');
    });

    it('falls back to the preferred currency and Other when the receipt does not say', async () => {
      anthropic.messages.create.mockResolvedValue({
        content: [
          {
            type: 'tool_use',
            name: 'record_receipt',
            input: { is_receipt: true, amount: 12.5, currency: null, category: 'Nonsense', date: null, merchant: null },
          },
        ],
      });

      const result = await service.scanReceiptForUser(user, 'session-id', image, 'EUR');

      expect(result.message.receipt).toEqual(
        expect.objectContaining({ amount: '12.50', currency: 'EUR', category: 'Other', note: null }),
      );
    });

    it('says it could not read the photo when it is not a receipt', async () => {
      anthropic.messages.create.mockResolvedValue({
        content: [
          {
            type: 'tool_use',
            name: 'record_receipt',
            input: { is_receipt: false, amount: null, currency: null, category: 'Other', date: null, merchant: null },
          },
        ],
      });

      const result = await service.scanReceiptForUser(user, 'session-id', image, 'XAF');

      expect(result.message.receipt).toBeNull();
      expect(result.message.content).toContain("couldn't read that receipt");
    });

    it('says it could not read the photo when Claude fails', async () => {
      anthropic.messages.create.mockRejectedValue(new Error('overloaded'));

      const result = await service.scanReceiptForUser(user, 'session-id', image, 'XAF');

      expect(result.message.receipt).toBeNull();
    });

    it('saves a confirmed receipt as an expense, applying the user changes (and the new name for an old draft), and links it', async () => {
      messagesRepository.findOne.mockResolvedValue({
        id: 'msg-id',
        sessionId: 'session-id',
        userId: user.id,
        receipt: { amount: '4500.00', currency: 'XAF', category: 'Food', date: '2026-12-07', note: 'Super U' },
        receiptExpenseId: null,
      });
      expensesService.createForUser.mockResolvedValue({ id: 'expense-id' });

      const result = await service.saveReceiptForUser(user, 'session-id', 'msg-id', { amount: '5000.00' });

      expect(expensesService.createForUser).toHaveBeenCalledWith(
        user,
        expect.objectContaining({
          amount: '5000.00',
          currency: 'XAF',
          category: 'Food & Drinks', // the draft was scanned when the category was still called "Food"
          note: 'Super U',
          isRecurring: false,
        }),
      );
      expect(result.message.receiptExpenseId).toBe('expense-id');
    });

    it('locks the receipt message while saving so it cannot be saved twice at once', async () => {
      messagesRepository.findOne.mockResolvedValue({
        id: 'msg-id',
        receipt: { amount: '4500.00', currency: 'XAF', category: 'Food', date: '2026-12-07', note: null },
        receiptExpenseId: null,
      });
      expensesService.createForUser.mockResolvedValue({ id: 'expense-id' });

      await service.saveReceiptForUser(user, 'session-id', 'msg-id', {});

      expect(messagesRepository.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ lock: { mode: 'pessimistic_write' } }),
      );
    });

    it('refuses to save the same receipt twice', async () => {
      messagesRepository.findOne.mockResolvedValue({
        id: 'msg-id',
        receipt: { amount: '1.00', currency: 'XAF', category: 'Food', date: '2026-12-07', note: null },
        receiptExpenseId: 'already-saved',
      });

      await expect(service.saveReceiptForUser(user, 'session-id', 'msg-id', {})).rejects.toThrow(
        'already been saved',
      );
      expect(expensesService.createForUser).not.toHaveBeenCalled();
    });

    it('404s when the message has no receipt', async () => {
      messagesRepository.findOne.mockResolvedValue({ id: 'msg-id', receipt: null });

      await expect(service.saveReceiptForUser(user, 'session-id', 'msg-id', {})).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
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
