import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';

import { User } from '../../users/entities/user.entity';
import { SavingsGoal } from './savings-goal.entity';

@Entity('daily_savings_entries')
@Index('IDX_daily_savings_user_date', ['userId', 'date'])
export class DailySavings {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @ManyToOne(() => User, (user) => user.dailySavingsEntries, { onDelete: 'CASCADE', nullable: false })
  @JoinColumn({ name: 'userId' })
  user!: User;

  @Column({ type: 'uuid' })
  userId!: string;

  @ManyToOne(() => SavingsGoal, (goal) => goal.savingsEntries, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'goalId' })
  goal!: SavingsGoal | null;

  @Column({ type: 'uuid', nullable: true })
  goalId!: string | null;

  @Column({ type: 'date' })
  date!: string;

  @Column({ type: 'numeric', precision: 14, scale: 2 })
  amount!: string;

  @Column({ length: 3 })
  currency!: string;

  @Column({ type: 'varchar', length: 240, nullable: true })
  note!: string | null;

  @CreateDateColumn()
  createdAt!: Date;
}
