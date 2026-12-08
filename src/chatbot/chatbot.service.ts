import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { Repository } from 'typeorm';
import type Anthropic from '@anthropic-ai/sdk';

import { BudgetService } from '../budget/budget.service';
import { ExpensesService } from '../expenses/expenses.service';
import { SavingsService } from '../savings/savings.service';
import { User } from '../users/entities/user.entity';
import { ChatMessage, ChatMessageRole } from './entities/chat-message.entity';
import { ChatSession } from './entities/chat-session.entity';
import { ANTHROPIC_CLIENT } from './anthropic-client.provider';

const HISTORY_LIMIT = 12;
const FALLBACK_REPLY =
  "I'm having trouble reaching my brain right now. Please try again in a moment.";

@Injectable()
export class ChatbotService {
  private readonly logger = new Logger(ChatbotService.name);

  constructor(
    @InjectRepository(ChatSession)
    private readonly sessionsRepository: Repository<ChatSession>,
    @InjectRepository(ChatMessage)
    private readonly messagesRepository: Repository<ChatMessage>,
    private readonly expensesService: ExpensesService,
    private readonly savingsService: SavingsService,
    private readonly budgetService: BudgetService,
    private readonly configService: ConfigService,
    @Inject(ANTHROPIC_CLIENT) private readonly anthropic: Anthropic,
  ) {}

  async createSessionForUser(user: User): Promise<{ session: ChatSession; messages: ChatMessage[] }> {
    const session = await this.sessionsRepository.save(
      this.sessionsRepository.create({ user, userId: user.id, title: 'New chat' }),
    );

    const greeting = await this.messagesRepository.save(
      this.messagesRepository.create({
        session,
        sessionId: session.id,
        user,
        userId: user.id,
        role: ChatMessageRole.BOT,
        content:
          "Hi, I'm your Jangora AI assistant. Ask me about your spending, savings or budgeting, and I can explain financial concepts or share tips to help you save more.",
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

    const replyText = await this.generateReply(user, session);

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

  private async generateReply(user: User, session: ChatSession): Promise<string> {
    try {
      const [systemPrompt, history] = await Promise.all([
        this.buildSystemPrompt(user),
        this.buildHistory(session),
      ]);

      const completion = await this.anthropic.messages.create({
        model: this.configService.get<string>('anthropic.model') || 'claude-haiku-4-5-20251001',
        system: systemPrompt,
        messages: history,
        max_tokens: 1024,
        temperature: 0.4,
      });

      const firstBlock = completion.content[0];
      const reply = firstBlock?.type === 'text' ? firstBlock.text.trim() : '';
      return reply || FALLBACK_REPLY;
    } catch (error) {
      this.logger.warn(`Anthropic request failed, using fallback reply: ${(error as Error).message}`);
      return FALLBACK_REPLY;
    }
  }

  private async buildHistory(session: ChatSession): Promise<Anthropic.MessageParam[]> {
    const recent = await this.messagesRepository.find({
      where: { sessionId: session.id },
      order: { createdAt: 'DESC' },
      take: HISTORY_LIMIT,
    });

    return recent.reverse().map((message) => ({
      role: message.role === ChatMessageRole.USER ? ('user' as const) : ('assistant' as const),
      content: message.content,
    }));
  }

  private async buildSystemPrompt(user: User): Promise<string> {
    const [expenseSummary, savingsSummary, budgetEvaluation] = await Promise.all([
      this.expensesService.getSummaryForUser(user).catch(() => null),
      this.savingsService.getSummaryForUser(user).catch(() => null),
      this.budgetService.getEvaluationForUser(user).catch(() => null),
    ]);

    const topCategories = expenseSummary?.spendingByCategory
      .slice(0, 3)
      .map((row) => `${row.category}: ${row.total}`)
      .join(', ');

    return [
      "You are Jangora's in-app financial assistant. Be warm, concise, and practical.",
      'Use ONLY the account data listed below to answer questions about the user\'s own money.',
      'Never invent a number that is not given here. If something is not covered by this data,',
      'say so honestly and point them to the relevant tab in the app (Expenses, Savings, or Budget).',
      'You can freely explain general financial concepts (e.g. compound interest) without needing account data.',
      '',
      budgetEvaluation ? `Currency: ${budgetEvaluation.currency}.` : '',
      expenseSummary
        ? `Spent this month: ${expenseSummary.totalSpentThisMonth} (top categories: ${topCategories || 'none yet'}).`
        : 'Spending data is currently unavailable.',
      savingsSummary
        ? `Total saved: ${savingsSummary.totalSaved}. Active goals: ${savingsSummary.activeGoals}, completed: ${savingsSummary.completedGoals}.`
        : 'Savings data is currently unavailable.',
      budgetEvaluation
        ? `Monthly budget: ${budgetEvaluation.totalBudget}, spent so far: ${budgetEvaluation.totalSpent}, status: ${budgetEvaluation.status}.`
        : 'No budget has been set for this month.',
    ].join('\n');
  }
}
