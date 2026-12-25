import { ConflictException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { Repository } from 'typeorm';
import type Anthropic from '@anthropic-ai/sdk';

import { findBuiltInCategory, migrateCategoryName } from '../categories/category-names';
import { Expense, ExpenseCategory } from '../expenses/entities/expense.entity';
import { ExpensesService } from '../expenses/expenses.service';
import { DEFAULT_TIME_ZONE } from '../common/time-zone';
import { DEFAULT_ANTHROPIC_MODEL } from '../config/anthropic.config';
import { User } from '../users/entities/user.entity';
import { DEFAULT_LANGUAGE, Language } from '../common/language';
import { UserPreferencesService } from '../user-preferences/user-preferences.service';
import { fallbackReplyText, greetingText, languageInstruction, receiptReadText } from './chat-messages';
import { ChatMessage, ChatMessageRole, ReceiptDraft } from './entities/chat-message.entity';
import { ChatSession } from './entities/chat-session.entity';
import { ANTHROPIC_CLIENT } from './anthropic-client.provider';
import { FinancialContextService } from './financial-context.service';

const HISTORY_LIMIT = 12;

export type ReceiptImageType = 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp';

export interface ReceiptImage {
  buffer: Buffer;
  mimetype: ReceiptImageType;
}

/** Fields the user may change on the confirm card (or in the edit form) before saving. */
export type ReceiptSaveInput = Partial<Omit<ReceiptDraft, 'date'> & { date: Date }>;

const RECEIPT_TOOL: Anthropic.Tool = {
  name: 'record_receipt',
  description: 'Record the expense details read from a receipt photo.',
  strict: true,
  input_schema: {
    type: 'object',
    additionalProperties: false,
    required: ['is_receipt', 'amount', 'currency', 'category', 'date', 'merchant'],
    properties: {
      is_receipt: {
        type: 'boolean',
        description: 'False if the image is not a readable receipt or invoice.',
      },
      amount: {
        type: ['number', 'null'],
        description: 'The final total paid, as a number without currency symbols. Null if unreadable.',
      },
      currency: {
        type: ['string', 'null'],
        description: 'ISO 4217 code (e.g. XAF, USD, EUR). Null if not shown on the receipt.',
      },
      category: {
        type: 'string',
        // Built-in categories only: the user can switch to one of their own on the confirm card.
        enum: Object.values(ExpenseCategory),
        description: 'The expense category that fits best.',
      },
      date: {
        type: ['string', 'null'],
        description: 'Purchase date as YYYY-MM-DD. Null if not shown.',
      },
      merchant: {
        type: ['string', 'null'],
        description: 'Shop or business name, short. Null if not shown.',
      },
    },
  },
};

interface ReceiptToolInput {
  is_receipt: boolean;
  amount: number | null;
  currency: string | null;
  category: string;
  date: string | null;
  merchant: string | null;
}
@Injectable()
export class ChatbotService {
  private readonly logger = new Logger(ChatbotService.name);

  constructor(
    @InjectRepository(ChatSession)
    private readonly sessionsRepository: Repository<ChatSession>,
    @InjectRepository(ChatMessage)
    private readonly messagesRepository: Repository<ChatMessage>,
    private readonly expensesService: ExpensesService,
    private readonly financialContextService: FinancialContextService,
    private readonly userPreferencesService: UserPreferencesService,
    private readonly configService: ConfigService,
    @Inject(ANTHROPIC_CLIENT) private readonly anthropic: Anthropic,
  ) {}

  async createSessionForUser(user: User): Promise<{ session: ChatSession; messages: ChatMessage[] }> {
    const session = await this.sessionsRepository.save(
      this.sessionsRepository.create({ user, userId: user.id, title: 'New chat' }),
    );

    const language = await this.userPreferencesService.getLanguageForUser(user);

    const greeting = await this.messagesRepository.save(
      this.messagesRepository.create({
        session,
        sessionId: session.id,
        user,
        userId: user.id,
        role: ChatMessageRole.BOT,
        content: greetingText(language),
      }),
    );

    return { session, messages: [greeting] };
  }

  async listSessionsForUser(user: User): Promise<ChatSession[]> {
    return this.sessionsRepository.find({
      where: { userId: user.id },
      order: { updatedAt: 'DESC' },
    });
  }

  async getSessionForUser(user: User, id: string): Promise<{ session: ChatSession; messages: ChatMessage[] }> {
    const session = await this.findOwnedSession(user, id);
    const messages = await this.messagesRepository.find({
      where: { sessionId: session.id },
      order: { createdAt: 'ASC' },
    });

    return { session, messages };
  }

  async deleteSessionForUser(user: User, id: string): Promise<void> {
    const result = await this.sessionsRepository.delete({ id, userId: user.id });

    if (!result.affected) {
      throw new NotFoundException('Chat session was not found.');
    }
  }

  async sendMessageForUser(
    user: User,
    sessionId: string,
    content: string,
    timeZone = DEFAULT_TIME_ZONE,
  ): Promise<{ message: ChatMessage; session: ChatSession }> {
    const session = await this.findOwnedSession(user, sessionId);

    await this.messagesRepository.save(
      this.messagesRepository.create({
        session,
        sessionId: session.id,
        user,
        userId: user.id,
        role: ChatMessageRole.USER,
        content,
      }),
    );

    if (session.title === 'New chat') {
      session.title = content.length > 40 ? `${content.slice(0, 40)}…` : content;
    }
    session.updatedAt = new Date();
    const updatedSession = await this.sessionsRepository.save(session);

    const replyText = await this.generateReply(user, session, timeZone);

    const message = await this.messagesRepository.save(
      this.messagesRepository.create({
        session,
        sessionId: session.id,
        user,
        userId: user.id,
        role: ChatMessageRole.BOT,
        content: replyText,
      }),
    );

    return { message, session: updatedSession };
  }

  private async findOwnedSession(user: User, id: string): Promise<ChatSession> {
    const session = await this.sessionsRepository.findOne({ where: { id, userId: user.id } });

    if (!session) {
      throw new NotFoundException('Chat session was not found.');
    }

    return session;
  }

  private async generateReply(user: User, session: ChatSession, timeZone: string): Promise<string> {
    const language = await this.userPreferencesService.getLanguageForUser(user).catch(() => DEFAULT_LANGUAGE);

    try {
      const [systemPrompt, history] = await Promise.all([
        this.buildSystemPrompt(user, timeZone, language),
        this.buildHistory(session),
      ]);

      const completion = await this.anthropic.messages.create({
        model: this.modelName(),
        system: systemPrompt,
        messages: history,
        max_tokens: 1024,
        temperature: 0.4,
      });

      const firstBlock = completion.content[0];
      const reply = firstBlock?.type === 'text' ? firstBlock.text.trim() : '';
      return reply || fallbackReplyText(language);
    } catch (error) {
      this.logger.warn(`Anthropic request failed, using fallback reply: ${(error as Error).message}`);
      return fallbackReplyText(language);
    }
  }

  private async buildHistory(session: ChatSession): Promise<Anthropic.MessageParam[]> {
    const recent = await this.messagesRepository.find({
      where: { sessionId: session.id },
      order: { createdAt: 'DESC' },
      take: HISTORY_LIMIT,
    });

    const history = recent.reverse().map((message) => ({
      role: message.role === ChatMessageRole.USER ? ('user' as const) : ('assistant' as const),
      content: message.content,
    }));

    // The API requires the conversation to start with a user turn; drop the greeting and any
    // other bot messages that come before the first user message.
    const firstUserIndex = history.findIndex((message) => message.role === 'user');
    return firstUserIndex === -1 ? [] : history.slice(firstUserIndex);
  }

  private modelName(): string {
    return this.configService.get<string>('anthropic.model') || DEFAULT_ANTHROPIC_MODEL;
  }

  /** Reads a receipt photo with Claude and posts a bot message holding the details to confirm. */
  async scanReceiptForUser(
    user: User,
    sessionId: string,
    image: ReceiptImage,
    defaultCurrency: string,
  ): Promise<{ userMessage: ChatMessage; message: ChatMessage; session: ChatSession }> {
    const session = await this.findOwnedSession(user, sessionId);

    const userMessage = await this.messagesRepository.save(
      this.messagesRepository.create({
        session,
        sessionId: session.id,
        user,
        userId: user.id,
        role: ChatMessageRole.USER,
        content: 'Sent a receipt photo',
      }),
    );

    if (session.title === 'New chat') {
      session.title = 'Receipt';
    }
    session.updatedAt = new Date();
    const updatedSession = await this.sessionsRepository.save(session);

    const draft = await this.readReceipt(image, defaultCurrency);
    const language = await this.userPreferencesService.getLanguageForUser(user);

    const message = await this.messagesRepository.save(
      this.messagesRepository.create({
        session,
        sessionId: session.id,
        user,
        userId: user.id,
        role: ChatMessageRole.BOT,
        content: receiptReadText(language, !!draft),
        receipt: draft,
      }),
    );

    return { userMessage, message, session: updatedSession };
  }

  /** Saves a scanned receipt as an expense, with any changes the user made, and links it to the message. */
  async saveReceiptForUser(
    user: User,
    sessionId: string,
    messageId: string,
    changes: ReceiptSaveInput,
  ): Promise<{ message: ChatMessage; expense: Expense }> {
    await this.findOwnedSession(user, sessionId);

    // The message row stays locked until the expense is saved, so two requests for the same
    // receipt (two devices, a retry) run one after the other and the second sees it as saved.
    return this.messagesRepository.manager.transaction(async (manager) => {
      const message = await manager.findOne(ChatMessage, {
        where: { id: messageId, sessionId, userId: user.id },
        lock: { mode: 'pessimistic_write' },
      });

      if (!message?.receipt) {
        throw new NotFoundException('Receipt was not found.');
      }

      if (message.receiptExpenseId) {
        throw new ConflictException('This receipt has already been saved.');
      }

      const draft = message.receipt;
      const expense = await this.expensesService.createForUser(user, {
        amount: changes.amount ?? draft.amount,
        currency: changes.currency ?? draft.currency,
        // A draft scanned before the category rename may still carry an old name ("Food").
        category: changes.category ?? migrateCategoryName(draft.category),
        date: changes.date ?? new Date(`${draft.date}T12:00:00`),
        note: changes.note !== undefined ? changes.note : draft.note,
        isRecurring: false,
        recurrenceType: null,
      });

      message.receiptExpenseId = expense.id;
      const savedMessage = await manager.save(message);

      return { message: savedMessage, expense };
    });
  }

  private async readReceipt(image: ReceiptImage, defaultCurrency: string): Promise<ReceiptDraft | null> {
    try {
      const response = await this.anthropic.messages.create({
        model: this.modelName(),
        max_tokens: 1024,
        system:
          'You read photos of receipts for a personal finance app. Always answer by calling the record_receipt tool ' +
          'exactly once. Use the final total actually paid. Never guess numbers you cannot read; use null instead.',
        tools: [RECEIPT_TOOL],
        tool_choice: { type: 'auto' },
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'image',
                source: { type: 'base64', media_type: image.mimetype, data: image.buffer.toString('base64') },
              },
              { type: 'text', text: 'Read this receipt and record it.' },
            ],
          },
        ],
      });

      const toolUse = response.content.find(
        (block): block is Anthropic.ToolUseBlock => block.type === 'tool_use' && block.name === RECEIPT_TOOL.name,
      );

      return toolUse ? this.toReceiptDraft(toolUse.input as ReceiptToolInput, defaultCurrency) : null;
    } catch (error) {
      this.logger.warn(`Receipt reading failed: ${(error as Error).message}`);
      return null;
    }
  }

  private toReceiptDraft(input: ReceiptToolInput, defaultCurrency: string): ReceiptDraft | null {
    if (!input?.is_receipt || typeof input.amount !== 'number' || !(input.amount > 0)) {
      return null;
    }

    const currency = /^[A-Za-z]{3}$/.test(input.currency ?? '') ? input.currency!.toUpperCase() : defaultCurrency;
    const category = (typeof input.category === 'string' && findBuiltInCategory(input.category)) || ExpenseCategory.OTHER;
    const date =
      input.date && /^\d{4}-\d{2}-\d{2}$/.test(input.date) && !Number.isNaN(new Date(input.date).getTime())
        ? input.date
        : new Date().toISOString().slice(0, 10);
    const merchant = input.merchant?.trim().slice(0, 240) || null;

    return { amount: input.amount.toFixed(2), currency, category, date, note: merchant };
  }

  private async buildSystemPrompt(user: User, timeZone: string, language: Language): Promise<string> {
    const context = await this.financialContextService.buildForUser(user, timeZone);

    return [
      "You are Jangora's in-app financial assistant. Be warm, concise, and practical.",
      "Use ONLY the account data listed below to answer questions about the user's own money.",
      'Never invent a number that is not given here. If something is not covered by this data,',
      'say so honestly and point them to the relevant part of the app (Home, Expenses, Savings, or Budget).',
      'You can freely explain general financial concepts (e.g. compound interest) without needing account data.',
      languageInstruction(language),
      '',
      context.text,
    ].join('\n');
  }
}
