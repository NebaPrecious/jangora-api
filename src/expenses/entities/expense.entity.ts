import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

import { User } from '../../users/entities/user.entity';

/**
 * The built-in expense categories (same names and order as the app's EXPENSE_CATEGORIES).
 * Users can also create their own categories (see src/categories), so a stored category is any
 * of these names or one of the user's custom names.
 */
export enum ExpenseCategory {
  FOOD_AND_DRINKS = 'Food & Drinks',
  SHOPPING = 'Shopping',
  HOUSING = 'Housing',
  VEHICLE = 'Vehicle',
  TRANSPORTATION = 'Transportation',
  LIFE_AND_ENTERTAINMENT = 'Life & Entertainment',
  COMMUNICATION = 'Communication',
  INVESTMENTS = 'Investments',
  FINANCIAL_EXPENSES = 'Financial expenses',
  HEALTH = 'Health',
  OTHER = 'Other',
}

/** Length of expenses.category. Keep in sync with src/database/category-pre-sync.ts. */
export const EXPENSE_CATEGORY_COLUMN_LENGTH = 40;

export enum ExpenseRecurrenceType {
  DAILY = 'Daily',
  WEEKLY = 'Weekly',
  MONTHLY = 'Monthly',
}

@Entity('expenses')
@Index('IDX_expenses_user_date', ['userId', 'date'])
export class Expense {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE', nullable: false })
  @JoinColumn({ name: 'userId' })
  user!: User;

  @Column({ type: 'uuid' })
  userId!: string;

  @Column({ type: 'numeric', precision: 14, scale: 2 })
  amount!: string;

  @Column({ length: 3 })
  currency!: string;

  /** A built-in category name (ExpenseCategory) or the name of one of the user's custom categories. */
  @Column({ type: 'varchar', length: EXPENSE_CATEGORY_COLUMN_LENGTH })
  category!: string;

  @Column({ type: 'timestamptz' })
  date!: Date;

  @Column({ type: 'varchar', length: 240, nullable: true })
  note!: string | null;

  @Column({ default: false })
  isRecurring!: boolean;

  @Column({ type: 'enum', enum: ExpenseRecurrenceType, nullable: true })
  recurrenceType!: ExpenseRecurrenceType | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
