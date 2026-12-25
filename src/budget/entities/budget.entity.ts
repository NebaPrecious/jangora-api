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
/** Amount per category name (built-in or the user's custom categories), as 2-decimal strings. */
export type CategoryBudgets = Record<string, string>;

@Entity('budgets')
// One budget per user, month and currency: a user can budget in several currencies side by side.
@Index('IDX_budgets_user_period', ['userId', 'year', 'month', 'currency'], { unique: true })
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

  /** When on, the month after this one offers to move the unused budget to savings. */
  @Column({ default: false })
  carryOverEnabled!: boolean;

  /** Set once the offer for this month was answered (moved or dismissed), so it is not shown again. */
  @Column({ type: 'timestamptz', nullable: true })
  carryOverResolvedAt!: Date | null;

  /** What was moved to savings; null when the offer was dismissed or has not been answered. */
  @Column({ type: 'numeric', precision: 14, scale: 2, nullable: true })
  carryOverMovedAmount!: string | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
