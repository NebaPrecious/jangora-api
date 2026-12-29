import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import type Anthropic from '@anthropic-ai/sdk';
import { Repository } from 'typeorm';

import { DEFAULT_ANTHROPIC_MODEL } from '../config/anthropic.config';
import { Language } from '../common/language';
import { DEFAULT_TIME_ZONE } from '../common/time-zone';
import { UserPreferencesService } from '../user-preferences/user-preferences.service';
import { User } from '../users/entities/user.entity';
import { languageInstruction } from './chat-messages';
import { ANTHROPIC_CLIENT } from './anthropic-client.provider';
import { DailyTip } from './entities/daily-tip.entity';
import { FinancialContextService } from './financial-context.service';

const MAX_TIP_LENGTH = 280;

@Injectable()
export class DailyTipService {
  private readonly logger = new Logger(DailyTipService.name);

  constructor(
    @InjectRepository(DailyTip)
    private readonly tipsRepository: Repository<DailyTip>,
    private readonly financialContextService: FinancialContextService,
    private readonly userPreferencesService: UserPreferencesService,
    private readonly configService: ConfigService,
    @Inject(ANTHROPIC_CLIENT) private readonly anthropic: Anthropic,
  ) {}

  /**
   * Returns today's tip, writing it with Claude the first time it is asked for.
   * Returns null when the user has no data yet or the tip can't be written; Home then hides the card.
   */
  async getTipForUser(
    user: User,
    date: string,
    timeZone = DEFAULT_TIME_ZONE,
  ): Promise<{ date: string; tip: string | null }> {
    const language = await this.userPreferencesService.getLanguageForUser(user);
    const existing = await this.tipsRepository.findOne({ where: { userId: user.id, date, language } });

    if (existing) {
      return { date, tip: existing.content };
    }

    const context = await this.financialContextService.buildForUser(user, timeZone);

    if (!context.hasData) {
      return { date, tip: null };
    }

    const content = await this.writeTip(context.text, language);

    if (!content) {
      return { date, tip: null };
    }

    // Another request may have saved today's tip meanwhile; keep whichever was saved first.
    await this.tipsRepository
      .createQueryBuilder()
      .insert()
      .into(DailyTip)
      .values({ userId: user.id, date, language, content })
      .orIgnore()
      .execute();

    const saved = await this.tipsRepository.findOne({ where: { userId: user.id, date, language } });
    return { date, tip: saved?.content ?? content };
  }

  private async writeTip(contextText: string, language: Language): Promise<string | null> {
    try {
      const response = await this.anthropic.messages.create({
        model: this.configService.get<string>('anthropic.model') || DEFAULT_ANTHROPIC_MODEL,
        max_tokens: 300,
        system: [
          "You write the daily money tip shown on the home screen of Jangora, a personal finance app.",
          'Write ONE tip of at most two short sentences (under 220 characters), based on the account data below.',
          'Be warm, specific and encouraging, never guilt-tripping. Mention a real number from the data when it helps.',
          'Never invent numbers that are not in the data. No greeting, no emoji, no quotation marks, no markdown.',
          languageInstruction(language),
          '',
          contextText,
        ].join('\n'),
        messages: [{ role: 'user', content: "Write today's tip." }],
      });

      const text = response.content
        .filter((block): block is Anthropic.TextBlock => block.type === 'text')
        .map((block) => block.text)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();

      return text ? text.slice(0, MAX_TIP_LENGTH) : null;
    } catch (error) {
      this.logger.warn(`Daily tip could not be written: ${(error as Error).message}`);
      return null;
    }
  }
}
