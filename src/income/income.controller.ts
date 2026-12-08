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
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Request } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';

import { FirebaseAuthGuard } from '../auth/firebase-auth.guard';
import {
  rejectUnknownKeys,
  validateBooleanValue,
  validateCurrencyCode,
  validateDateValue,
  validateEnumValue,
  validateMoneyAmount,
  validateOptionalNote,
  validatePageNumber,
  validateUuid,
} from '../common/input-validators';
import { User } from '../users/entities/user.entity';
import { UsersService } from '../users/users.service';
import type { CreateIncomeDto, IncomeQueryDto, UpdateIncomeDto } from './dto/income.dto';
import { IncomeRecurrenceType, IncomeSource } from './entities/income.entity';
import { IncomeInput, IncomeService } from './income.service';

interface AuthenticatedRequest extends Request {
  user: DecodedIdToken;
}

const ALLOWED_INCOME_KEYS = ['amount', 'currency', 'source', 'date', 'note', 'isRecurring', 'recurrenceType'];
const INCOME_SOURCES = Object.values(IncomeSource);
const RECURRENCE_TYPES = Object.values(IncomeRecurrenceType);
const NOT_FOUND = 'Income was not found.';
const UNSUPPORTED_FIELD = 'Unsupported income field was provided.';
const INVALID_SOURCE = 'Please choose a valid income source.';
const INVALID_DATE = 'Please choose a valid income date.';
const INVALID_RECURRING = 'Recurring income must be true or false.';

@Controller('income')
@UseGuards(FirebaseAuthGuard)
export class IncomeController {
  constructor(
    private readonly incomeService: IncomeService,
    private readonly usersService: UsersService,
  ) {}

  @Post()
  async createIncome(@Req() request: AuthenticatedRequest, @Body() body: CreateIncomeDto) {
    const user = await this.getAuthenticatedUser(request);
    return this.incomeService.createForUser(user, this.validateCreateBody(body));
  }

  @Get()
  async getIncome(@Req() request: AuthenticatedRequest, @Query() query: IncomeQueryDto) {
    const user = await this.getAuthenticatedUser(request);
    return this.incomeService.findForUser(user, this.validateQuery(query));
  }

  @Get(':id')
  async getIncomeById(@Req() request: AuthenticatedRequest, @Param('id') id: string) {
    const user = await this.getAuthenticatedUser(request);
    return this.incomeService.findOneForUser(user, validateUuid(id, NOT_FOUND));
  }

  @Patch(':id')
  async updateIncome(@Req() request: AuthenticatedRequest, @Param('id') id: string, @Body() body: UpdateIncomeDto) {
    const user = await this.getAuthenticatedUser(request);
    const input = this.validateUpdateBody(body);
    return this.incomeService.updateForUser(user, validateUuid(id, NOT_FOUND), input);
  }

  @Delete(':id')
  async deleteIncome(@Req() request: AuthenticatedRequest, @Param('id') id: string) {
    const user = await this.getAuthenticatedUser(request);
    await this.incomeService.deleteForUser(user, validateUuid(id, NOT_FOUND));
    return { message: 'Income deleted successfully.' };
  }

  private async getAuthenticatedUser(request: AuthenticatedRequest): Promise<User> {
    const user = await this.usersService.findByFirebaseUid(request.user.uid);

    if (!user) {
      throw new NotFoundException('Authenticated user has not been synchronized.');
    }

    return user;
  }

  private validateCreateBody(body: CreateIncomeDto): Required<IncomeInput> {
    rejectUnknownKeys(body, ALLOWED_INCOME_KEYS, UNSUPPORTED_FIELD);

    const isRecurring = validateBooleanValue(body.isRecurring, INVALID_RECURRING);

    return {
      amount: validateMoneyAmount(body.amount),
      currency: validateCurrencyCode(body.currency),
      source: validateEnumValue(body.source, INCOME_SOURCES, INVALID_SOURCE),
      date: validateDateValue(body.date, INVALID_DATE),
      note: validateOptionalNote(body.note, 'Income note'),
      isRecurring,
      recurrenceType: this.validateRecurrenceType(body.recurrenceType, isRecurring),
    };
  }

  private validateUpdateBody(body: UpdateIncomeDto): IncomeInput {
    rejectUnknownKeys(body, ALLOWED_INCOME_KEYS, UNSUPPORTED_FIELD);

    if (!body || Object.keys(body).length === 0) {
      throw new BadRequestException('Please provide at least one income field to update.');
    }

    const input: IncomeInput = {};

    if (body.amount !== undefined) input.amount = validateMoneyAmount(body.amount);
    if (body.currency !== undefined) input.currency = validateCurrencyCode(body.currency);
    if (body.source !== undefined) input.source = validateEnumValue(body.source, INCOME_SOURCES, INVALID_SOURCE);
    if (body.date !== undefined) input.date = validateDateValue(body.date, INVALID_DATE);
    if (body.note !== undefined) input.note = validateOptionalNote(body.note, 'Income note');
    if (body.isRecurring !== undefined) input.isRecurring = validateBooleanValue(body.isRecurring, INVALID_RECURRING);

    if (body.recurrenceType !== undefined || input.isRecurring !== undefined) {
      input.recurrenceType = this.validateRecurrenceType(body.recurrenceType, input.isRecurring ?? true);
    }

    return input;
  }

  private validateQuery(query: IncomeQueryDto) {
    const isBlank = (value: unknown) => value === undefined || value === '';

    return {
      search: typeof query.search === 'string' ? query.search.trim().slice(0, 80) || undefined : undefined,
      source: isBlank(query.source) ? undefined : validateEnumValue(query.source, INCOME_SOURCES, INVALID_SOURCE),
      dateFrom: isBlank(query.dateFrom) ? undefined : validateDateValue(query.dateFrom, INVALID_DATE),
      dateTo: isBlank(query.dateTo) ? undefined : validateDateValue(query.dateTo, INVALID_DATE),
      page: validatePageNumber(query.page, 1, 1, 100000),
      limit: validatePageNumber(query.limit, 20, 1, 50),
    };
  }

  private validateRecurrenceType(value: unknown, isRecurring: boolean): IncomeRecurrenceType | null {
    if (!isRecurring) {
      return null;
    }

    return validateEnumValue(value, RECURRENCE_TYPES, 'Please choose a valid recurrence type.');
  }
}
