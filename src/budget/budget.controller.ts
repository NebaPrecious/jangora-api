import { BadRequestException, Body, Controller, Get, HttpCode, NotFoundException, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';

import { FirebaseAuthGuard } from '../auth/firebase-auth.guard';
import { NotifyAfter } from '../common/notify-after.decorator';
import { UserTimeZone } from '../common/time-zone';
import { ExpenseCategory } from '../expenses/entities/expense.entity';
import { User } from '../users/entities/user.entity';
import { UsersService } from '../users/users.service';
import { BudgetCarryOverService } from './budget-carry-over.service';
import { BudgetReportsService } from './budget-reports.service';
import { BudgetService, BudgetSettingsInput } from './budget.service';
import { CategoryBudgets } from './entities/budget.entity';
import type { BudgetSettingsDto } from './dto/budget-settings.dto';

interface AuthenticatedRequest extends Request {
  user: DecodedIdToken;
}

const BUDGET_KEYS = ['totalBudget', 'currency', 'categoryBudgets', 'carryOverEnabled'];
const EXPENSE_CATEGORIES = Object.values(ExpenseCategory);

@Controller('budget')
@UseGuards(FirebaseAuthGuard)
export class BudgetController {
  constructor(
    private readonly budgetService: BudgetService,
    private readonly carryOverService: BudgetCarryOverService,
    private readonly reportsService: BudgetReportsService,
    private readonly usersService: UsersService,
  ) {}

  @Get()
  async getBudget(
    @Req() request: AuthenticatedRequest,
    @UserTimeZone() timeZone: string,
    @Query('currency') currency?: string,
  ) {
    const user = await this.getAuthenticatedUser(request);
    return this.budgetService.getCurrentBudgetForUser(user, new Date(), timeZone, this.optionalCurrency(currency));
  }

  @NotifyAfter('budget')
  @Patch()
  async updateBudget(
    @Req() request: AuthenticatedRequest,
    @Body() body: BudgetSettingsDto,
    @UserTimeZone() timeZone: string,
  ) {
    const user = await this.getAuthenticatedUser(request);
    return this.budgetService.upsertCurrentBudgetForUser(user, this.validateSettings(body), new Date(), timeZone);
  }

  @Get('evaluation')
  async getEvaluation(
    @Req() request: AuthenticatedRequest,
    @UserTimeZone() timeZone: string,
    @Query('currency') currency?: string,
  ) {
    const user = await this.getAuthenticatedUser(request);
    return this.budgetService.getEvaluationForUser(user, new Date(), timeZone, this.optionalCurrency(currency));
  }

  /** The currencies the user has budgets in (preferred first) — for the currency switcher. */
  @Get('currencies')
  async getCurrencies(@Req() request: AuthenticatedRequest, @UserTimeZone() timeZone: string) {
    const user = await this.getAuthenticatedUser(request);
    return this.budgetService.getBudgetCurrenciesForUser(user, new Date(), timeZone);
  }

  @Get('carry-over')
  async getCarryOver(
    @Req() request: AuthenticatedRequest,
    @UserTimeZone() timeZone: string,
    @Query('currency') currency?: string,
  ) {
    const user = await this.getAuthenticatedUser(request);
    return this.carryOverService.getOffer(user, new Date(), timeZone, this.optionalCurrency(currency));
  }

  @Post('carry-over/move')
  @HttpCode(200)
  async moveCarryOver(
    @Req() request: AuthenticatedRequest,
    @UserTimeZone() timeZone: string,
    @Query('currency') currency?: string,
  ) {
    const user = await this.getAuthenticatedUser(request);
    return this.carryOverService.moveToSavings(user, new Date(), timeZone, this.optionalCurrency(currency));
  }

  @Post('carry-over/dismiss')
  @HttpCode(204)
  async dismissCarryOver(
    @Req() request: AuthenticatedRequest,
    @UserTimeZone() timeZone: string,
    @Query('currency') currency?: string,
  ): Promise<void> {
    const user = await this.getAuthenticatedUser(request);
    await this.carryOverService.dismiss(user, new Date(), timeZone, this.optionalCurrency(currency));
  }

  @Get('reports/monthly')
  async getMonthlyReport(
    @Req() request: AuthenticatedRequest,
    @UserTimeZone() timeZone: string,
    @Query('month') month?: string,
    @Query('currency') currency?: string,
  ) {
    const user = await this.getAuthenticatedUser(request);
    return this.reportsService.getMonthlyReport(user, month, new Date(), timeZone, this.optionalCurrency(currency));
  }

  @Get('reports/weekly')
  async getWeeklyReport(
    @Req() request: AuthenticatedRequest,
    @UserTimeZone() timeZone: string,
    @Query('week') week?: string,
    @Query('currency') currency?: string,
  ) {
    const user = await this.getAuthenticatedUser(request);
    return this.reportsService.getWeeklyReport(user, week, new Date(), timeZone, this.optionalCurrency(currency));
  }

  private async getAuthenticatedUser(request: AuthenticatedRequest): Promise<User> {
    const user = await this.usersService.findByFirebaseUid(request.user.uid);

    if (!user) {
      throw new NotFoundException('Authenticated user has not been synchronized.');
    }

    return user;
  }

  private validateSettings(body: BudgetSettingsDto): BudgetSettingsInput {
    this.rejectUnsupportedBodyKeys(body);

    if (!body || Object.keys(body).length === 0) {
      throw new BadRequestException('Please provide at least one budget field to update.');
    }

    const input: BudgetSettingsInput = {};

    if (body.totalBudget !== undefined) input.totalBudget = this.validateNonNegativeAmount(body.totalBudget);
    if (body.currency !== undefined) input.currency = this.validateCurrency(body.currency);
    if (body.categoryBudgets !== undefined) input.categoryBudgets = this.validateCategoryBudgets(body.categoryBudgets);
    if (body.carryOverEnabled !== undefined) {
      if (typeof body.carryOverEnabled !== 'boolean') {
        throw new BadRequestException('carryOverEnabled must be true or false.');
      }

      input.carryOverEnabled = body.carryOverEnabled;
    }

    return input;
  }

  private validateCategoryBudgets(value: Record<string, unknown>): CategoryBudgets {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      throw new BadRequestException('Please provide valid category budgets.');
    }

    const categoryBudgets: CategoryBudgets = {};

    for (const [category, amount] of Object.entries(value)) {
      if (!EXPENSE_CATEGORIES.includes(category as ExpenseCategory)) {
        throw new BadRequestException('Please choose a valid expense category.');
      }

      categoryBudgets[category as ExpenseCategory] = this.validateNonNegativeAmount(amount);
    }

    return categoryBudgets;
  }

  private rejectUnsupportedBodyKeys(body: object | null | undefined): void {
    const unsupportedKey = Object.keys(body ?? {}).find((key) => !BUDGET_KEYS.includes(key));

    if (unsupportedKey) {
      throw new BadRequestException('Unsupported budget field was provided.');
    }
  }

  private validateNonNegativeAmount(value: unknown): string {
    const amountText = typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : '';

    if (!/^\d+(\.\d{1,2})?$/.test(amountText) || Number(amountText) < 0) {
      throw new BadRequestException('Please enter a valid budget amount.');
    }

    return Number(amountText).toFixed(2);
  }

  private optionalCurrency(value: string | undefined): string | undefined {
    return value === undefined || value === '' ? undefined : this.validateCurrency(value);
  }

  private validateCurrency(value: unknown): string {
    if (typeof value !== 'string' || !/^[A-Za-z]{3}$/.test(value.trim())) {
      throw new BadRequestException('Please choose a valid currency.');
    }

    return value.trim().toUpperCase();
  }
}
