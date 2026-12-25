import { ExpenseRecurrenceType } from '../entities/expense.entity';

export interface CreateExpenseDto {
  amount: unknown;
  currency: unknown;
  category: unknown;
  date: unknown;
  note?: unknown;
  isRecurring: unknown;
  recurrenceType?: ExpenseRecurrenceType | null;
}
