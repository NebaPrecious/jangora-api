export interface CreateIncomeDto {
  amount: unknown;
  currency: unknown;
  source: unknown;
  date: unknown;
  note?: unknown;
  isRecurring: unknown;
  recurrenceType?: unknown;
}

export type UpdateIncomeDto = Partial<CreateIncomeDto>;

export interface IncomeQueryDto {
  search?: unknown;
  source?: unknown;
  dateFrom?: unknown;
  dateTo?: unknown;
  page?: unknown;
  limit?: unknown;
}
