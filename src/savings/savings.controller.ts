import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Request } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';

import { NotifyAfter } from '../common/notify-after.decorator';
import { FirebaseAuthGuard } from '../auth/firebase-auth.guard';
import { rejectUnknownKeys, validateEnumValue } from '../common/input-validators';
import { UserTimeZone } from '../common/time-zone';
import { User } from '../users/entities/user.entity';
import { UsersService } from '../users/users.service';
import type { CreateSavingsDepositDto } from './dto/create-savings-deposit.dto';
import type { CreateSavingsGoalDto } from './dto/create-savings-goal.dto';
import type { DailySavingsDto } from './dto/daily-savings.dto';
import type { UpdateSavingsGoalDto } from './dto/update-savings-goal.dto';
import { DailySavingsPlanInput, SavingsDepositInput, SavingsGoalInput, SavingsService } from './savings.service';
import { STREAK_FREQUENCIES } from './streak';
import { StreakPlanInput, StreakService } from './streak.service';

interface AuthenticatedRequest extends Request {
  user: DecodedIdToken;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const GOAL_KEYS = ['name', 'targetAmount', 'currency', 'targetDate'];
const UPDATE_GOAL_KEYS = [...GOAL_KEYS, 'currentAmount', 'isCompleted'];
const DEPOSIT_KEYS = ['amount', 'currency', 'date', 'note'];
const DAILY_KEYS = [...DEPOSIT_KEYS, 'goalId', 'isDailyModeEnabled', 'dailyTargetAmount', 'reminderTime'];
const STREAK_PLAN_KEYS = ['frequency', 'targetAmount'];

@Controller('savings')
@UseGuards(FirebaseAuthGuard)
export class SavingsController {
  constructor(
    private readonly savingsService: SavingsService,
    private readonly usersService: UsersService,
    private readonly streakService: StreakService,
  ) {}

  /** The savings streak, freezes, history and badges, worked out in the user's time zone. */
  @Get('streak')
  async getStreak(@Req() request: AuthenticatedRequest, @UserTimeZone() timeZone: string) {
    const user = await this.getAuthenticatedUser(request);
    return this.streakService.getSummaryForUser(user, new Date(), timeZone);
  }

  @Put('streak/plan')
  async saveStreakPlan(@Req() request: AuthenticatedRequest, @Body() body: unknown, @UserTimeZone() timeZone: string) {
    const user = await this.getAuthenticatedUser(request);
    return this.streakService.savePlanForUser(user, this.validateStreakPlan(body), new Date(), timeZone);
  }

  @Post('goals')
  async createGoal(@Req() request: AuthenticatedRequest, @Body() body: CreateSavingsGoalDto) {
    const user = await this.getAuthenticatedUser(request);
    return this.savingsService.createGoalForUser(user, this.validateCreateGoal(body));
  }

  @Get('goals')
  async getGoals(@Req() request: AuthenticatedRequest) {
    const user = await this.getAuthenticatedUser(request);
    return this.savingsService.findGoalsForUser(user);
  }

  @Get('goals/:id')
  async getGoal(@Req() request: AuthenticatedRequest, @Param('id') id: string) {
    const user = await this.getAuthenticatedUser(request);
    return this.savingsService.findGoalForUser(user, this.validateId(id));
  }

  @NotifyAfter('savings')
  @Patch('goals/:id')
  async updateGoal(@Req() request: AuthenticatedRequest, @Param('id') id: string, @Body() body: UpdateSavingsGoalDto) {
    const user = await this.getAuthenticatedUser(request);
    return this.savingsService.updateGoalForUser(user, this.validateId(id), this.validateUpdateGoal(body));
  }

  @Delete('goals/:id')
  async deleteGoal(@Req() request: AuthenticatedRequest, @Param('id') id: string) {
    const user = await this.getAuthenticatedUser(request);
    await this.savingsService.deleteGoalForUser(user, this.validateId(id));
    return { message: 'Savings goal deleted successfully.' };
  }

  @NotifyAfter('savings')
  @Post('goals/:id/deposits')
  async addGoalDeposit(
    @Req() request: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: CreateSavingsDepositDto,
  ) {
    const user = await this.getAuthenticatedUser(request);
    return this.savingsService.addDepositForUser(user, this.validateId(id), this.validateDeposit(body));
  }

  @NotifyAfter('savings')
  @Post('goals/:id/complete')
  async completeGoal(@Req() request: AuthenticatedRequest, @Param('id') id: string) {
    const user = await this.getAuthenticatedUser(request);
    return this.savingsService.completeGoalForUser(user, this.validateId(id));
  }

  @NotifyAfter('savings')
  @Post('daily')
  async saveDaily(@Req() request: AuthenticatedRequest, @Body() body: DailySavingsDto) {
    const user = await this.getAuthenticatedUser(request);
    this.rejectUnsupportedBodyKeys(body, DAILY_KEYS);

    if (body.amount === undefined) {
      return this.savingsService.upsertDailyPlanForUser(user, this.validateDailyPlan(body));
    }

    return this.savingsService.createDailySavingsForUser(user, this.validateDailyEntry(body));
  }

  @Get('daily')
  async getDaily(@Req() request: AuthenticatedRequest) {
    const user = await this.getAuthenticatedUser(request);
    return this.savingsService.getDailySavingsForUser(user);
  }

  @Get('summary')
  async getSummary(@Req() request: AuthenticatedRequest) {
    const user = await this.getAuthenticatedUser(request);
    return this.savingsService.getSummaryForUser(user);
  }

  private validateStreakPlan(body: unknown): StreakPlanInput {
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      throw new BadRequestException('Please choose how often you want to save.');
    }

    const input = body as Record<string, unknown>;
    rejectUnknownKeys(input, STREAK_PLAN_KEYS, 'Unsupported savings plan field was provided.');

    const frequency = validateEnumValue(input.frequency, STREAK_FREQUENCIES, 'Please choose daily, weekly or monthly.');
    const target = input.targetAmount ?? 0;
    const targetText = typeof target === 'number' ? String(target) : typeof target === 'string' ? target.trim() || '0' : '';

    if (!/^\d{1,12}(\.\d{1,2})?$/.test(targetText)) {
      throw new BadRequestException('Please enter a valid target amount (0 or more).');
    }

    return { frequency, targetAmount: Number(targetText).toFixed(2) };
  }

  private async getAuthenticatedUser(request: AuthenticatedRequest): Promise<User> {
    const user = await this.usersService.findByFirebaseUid(request.user.uid);

    if (!user) {
      throw new NotFoundException('Authenticated user has not been synchronized.');
    }

    return user;
  }

  private validateCreateGoal(body: CreateSavingsGoalDto): Required<Omit<SavingsGoalInput, 'currentAmount' | 'isCompleted'>> {
    this.rejectUnsupportedBodyKeys(body, GOAL_KEYS);

    return {
      name: this.validateName(body.name),
      targetAmount: this.validateAmount(body.targetAmount, 'Please enter a positive savings target.'),
      currency: this.validateCurrency(body.currency),
      targetDate: this.validateOptionalDate(body.targetDate),
    };
  }

  private validateUpdateGoal(body: UpdateSavingsGoalDto): SavingsGoalInput {
    this.rejectUnsupportedBodyKeys(body, UPDATE_GOAL_KEYS);

    if (!body || Object.keys(body).length === 0) {
      throw new BadRequestException('Please provide at least one savings goal field to update.');
    }

    const input: SavingsGoalInput = {};

    if (body.name !== undefined) input.name = this.validateName(body.name);
    if (body.targetAmount !== undefined) input.targetAmount = this.validateAmount(body.targetAmount, 'Please enter a positive savings target.');
    if (body.currentAmount !== undefined) input.currentAmount = this.validateNonNegativeAmount(body.currentAmount);
    if (body.currency !== undefined) input.currency = this.validateCurrency(body.currency);
    if (body.targetDate !== undefined) input.targetDate = this.validateOptionalDate(body.targetDate);
    if (body.isCompleted !== undefined) input.isCompleted = this.validateBoolean(body.isCompleted, 'Completion status must be true or false.');

    return input;
  }

  private validateDeposit(body: CreateSavingsDepositDto): SavingsDepositInput {
    this.rejectUnsupportedBodyKeys(body, DEPOSIT_KEYS);

    return {
      amount: this.validateAmount(body.amount, 'Please enter a positive savings amount.'),
      currency: this.validateCurrency(body.currency),
      date: this.validateDateOnly(body.date),
      note: this.validateNote(body.note),
    };
  }

  private validateDailyEntry(body: DailySavingsDto): SavingsDepositInput {
    this.rejectUnsupportedBodyKeys(body, DAILY_KEYS);

    const input = {
      amount: this.validateAmount(body.amount, 'Please enter a positive savings amount.'),
      currency: this.validateCurrency(body.currency),
      date: this.validateDateOnly(body.date),
      note: this.validateNote(body.note),
    };

    return {
      ...input,
      goalId: body.goalId === undefined || body.goalId === null || body.goalId === '' ? null : this.validateId(String(body.goalId)),
    };
  }

  private validateDailyPlan(body: DailySavingsDto): DailySavingsPlanInput {
    const input: DailySavingsPlanInput = {};

    if (body.isDailyModeEnabled !== undefined) {
      input.isEnabled = this.validateBoolean(body.isDailyModeEnabled, 'Daily savings mode must be true or false.');
    }
    if (body.dailyTargetAmount !== undefined) {
      input.dailyTargetAmount = this.validateNonNegativeAmount(body.dailyTargetAmount);
    }
    if (body.currency !== undefined) {
      input.currency = this.validateCurrency(body.currency);
    }
    if (body.reminderTime !== undefined) {
      input.reminderTime = this.validateReminderTime(body.reminderTime);
    }

    if (Object.keys(input).length === 0) {
      throw new BadRequestException('Please provide daily savings settings to save.');
    }

    return input;
  }

  private rejectUnsupportedBodyKeys(body: object | null | undefined, allowedKeys: string[]): void {
    const unsupportedKey = Object.keys(body ?? {}).find((key) => !allowedKeys.includes(key));

    if (unsupportedKey) {
      throw new BadRequestException('Unsupported savings field was provided.');
    }
  }

  private validateId(id: string): string {
    if (!UUID_PATTERN.test(id)) {
      throw new NotFoundException('Savings item was not found.');
    }

    return id;
  }

  private validateName(value: unknown): string {
    if (typeof value !== 'string') {
      throw new BadRequestException('Please name your savings goal.');
    }

    const name = value.trim();

    if (name.length < 2 || name.length > 80) {
      throw new BadRequestException('Savings goal name must be between 2 and 80 characters.');
    }

    return name;
  }

  private validateAmount(value: unknown, message: string): string {
    const amountText = this.getAmountText(value);

    if (!/^\d+(\.\d{1,2})?$/.test(amountText) || Number(amountText) <= 0) {
      throw new BadRequestException(message);
    }

    return Number(amountText).toFixed(2);
  }

  private validateNonNegativeAmount(value: unknown): string {
    const amountText = this.getAmountText(value);

    if (!/^\d+(\.\d{1,2})?$/.test(amountText) || Number(amountText) < 0) {
      throw new BadRequestException('Please enter a valid savings amount.');
    }

    return Number(amountText).toFixed(2);
  }

  private getAmountText(value: unknown): string {
    return typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : '';
  }

  private validateCurrency(value: unknown): string {
    if (typeof value !== 'string' || !/^[A-Za-z]{3}$/.test(value.trim())) {
      throw new BadRequestException('Please choose a valid currency.');
    }

    return value.trim().toUpperCase();
  }

  private validateOptionalDate(value: unknown): string | null {
    if (value === undefined || value === null || value === '') {
      return null;
    }

    return this.validateDateOnly(value);
  }

  private validateDateOnly(value: unknown): string {
    if (typeof value !== 'string') {
      throw new BadRequestException('Please choose a valid savings date.');
    }

    const normalized = value.trim();
    const date = new Date(`${normalized}T00:00:00.000Z`);

    if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized) || Number.isNaN(date.getTime())) {
      throw new BadRequestException('Please choose a valid savings date.');
    }

    return normalized;
  }

  private validateNote(value: unknown): string | null {
    if (value === undefined || value === null) {
      return null;
    }

    if (typeof value !== 'string') {
      throw new BadRequestException('Savings note must be text.');
    }

    const note = value.trim();

    if (note.length > 240) {
      throw new BadRequestException('Savings note must be 240 characters or fewer.');
    }

    return note || null;
  }

  private validateBoolean(value: unknown, message: string): boolean {
    if (typeof value !== 'boolean') {
      throw new BadRequestException(message);
    }

    return value;
  }

  private validateReminderTime(value: unknown): string | null {
    if (value === undefined || value === null || value === '') {
      return null;
    }

    if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value.trim())) {
      throw new BadRequestException('Please choose a valid reminder time.');
    }

    return value.trim();
  }
}
