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
import { ExpenseCategory } from '../../expenses/entities/expense.entity';

export type CategoryBudgets = Partial<Record<ExpenseCategory, string>>;

@Entity('budgets')
@Index('IDX_budgets_user_period', ['userId', 'year', 'month'], { unique: true })
export class Budget {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE', nullable: false })
  @JoinColumn({ name: 'userId' })
  user!: User;

  @Column({ type: 'uuid' })
  userId!: string;

  @Column({ type: 'smallint' })
  month!: number;

  @Column({ type: 'smallint' })
  year!: number;

  @Column({ type: 'numeric', precision: 14, scale: 2, default: '0.00' })
  totalBudget!: string;

  @Column({ length: 3, default: 'XAF' })
  currency!: string;

  @Column({ type: 'jsonb', default: {} })
  categoryBudgets!: CategoryBudgets;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
