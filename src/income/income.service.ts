import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, Repository } from 'typeorm';

import { escapeLikePattern } from '../common/input-validators';
import { User } from '../users/entities/user.entity';
import { Income, IncomeRecurrenceType, IncomeSource } from './entities/income.entity';

export interface IncomeInput {
  amount?: string;
  currency?: string;
  source?: IncomeSource;
  date?: Date;
  note?: string | null;
  isRecurring?: boolean;
  recurrenceType?: IncomeRecurrenceType | null;
}

export interface IncomeFilters {
  search?: string;
  source?: IncomeSource;
  dateFrom?: Date;
  dateTo?: Date;
  page: number;
  limit: number;
}

export interface IncomeListResult {
  data: Income[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

@Injectable()
export class IncomeService {
  constructor(
    @InjectRepository(Income)
    private readonly incomeRepository: Repository<Income>,
  ) {}

  async createForUser(user: User, input: Required<IncomeInput>): Promise<Income> {
    const income = this.incomeRepository.create({
      user,
      userId: user.id,
      amount: input.amount,
      currency: input.currency,
      source: input.source,
      date: input.date,
      note: input.note,
      isRecurring: input.isRecurring,
      recurrenceType: input.isRecurring ? input.recurrenceType : null,
    });

    return this.incomeRepository.save(income);
  }

  async findForUser(user: User, filters: IncomeFilters): Promise<IncomeListResult> {
    const query = this.incomeRepository
      .createQueryBuilder('income')
      .where('income.userId = :userId', { userId: user.id })
      .orderBy('income.date', 'DESC')
      .addOrderBy('income.createdAt', 'DESC')
      .skip((filters.page - 1) * filters.limit)
      .take(filters.limit);

    if (filters.search) {
      const pattern = `%${escapeLikePattern(filters.search)}%`;
      query.andWhere(
        new Brackets((qb) => {
          qb.where('income.note ILIKE :search', { search: pattern }).orWhere(
            'income.source::text ILIKE :search',
            { search: pattern },
          );
        }),
      );
    }

    if (filters.source) {
      query.andWhere('income.source = :source', { source: filters.source });
    }

    if (filters.dateFrom) {
      query.andWhere('income.date >= :dateFrom', { dateFrom: filters.dateFrom });
    }

    if (filters.dateTo) {
      query.andWhere('income.date <= :dateTo', { dateTo: filters.dateTo });
    }

    const [data, total] = await query.getManyAndCount();

    return {
      data,
      meta: {
        page: filters.page,
        limit: filters.limit,
        total,
        totalPages: Math.ceil(total / filters.limit),
      },
    };
  }

  async findOneForUser(user: User, id: string): Promise<Income> {
    const income = await this.incomeRepository.findOne({ where: { id, userId: user.id } });

    if (!income) {
      throw new NotFoundException('Income was not found.');
    }

    return income;
  }

  async updateForUser(user: User, id: string, input: IncomeInput): Promise<Income> {
    const income = await this.findOneForUser(user, id);

    if (input.amount !== undefined) income.amount = input.amount;
    if (input.currency !== undefined) income.currency = input.currency;
    if (input.source !== undefined) income.source = input.source;
    if (input.date !== undefined) income.date = input.date;
    if (input.note !== undefined) income.note = input.note;

    if (input.isRecurring !== undefined) {
      income.isRecurring = input.isRecurring;
      income.recurrenceType = input.isRecurring ? (input.recurrenceType ?? income.recurrenceType) : null;
    } else if (input.recurrenceType !== undefined) {
      income.recurrenceType = income.isRecurring ? input.recurrenceType : null;
    }

    return this.incomeRepository.save(income);
  }

  async deleteForUser(user: User, id: string): Promise<void> {
    const result = await this.incomeRepository.delete({ id, userId: user.id });

    if (!result.affected) {
      throw new NotFoundException('Income was not found.');
    }
  }
}
