import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

import { User } from '../../users/entities/user.entity';
import { DailySavings } from './daily-savings.entity';

@Entity('savings_goals')
@Index('IDX_savings_goals_user_completed', ['userId', 'isCompleted'])
export class SavingsGoal {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @ManyToOne(() => User, (user) => user.savingsGoals, { onDelete: 'CASCADE', nullable: false })
  @JoinColumn({ name: 'userId' })
  user!: User;

  @Column({ type: 'uuid' })
  userId!: string;

  @Column({ type: 'varchar', length: 80 })
  name!: string;

  @Column({ type: 'numeric', precision: 14, scale: 2 })
  targetAmount!: string;

  @Column({ type: 'numeric', precision: 14, scale: 2, default: '0.00' })
  currentAmount!: string;

  @Column({ length: 3 })
  currency!: string;

  @Column({ type: 'date', nullable: true })
  targetDate!: string | null;

  @Column({ default: false })
  isCompleted!: boolean;

  @OneToMany(() => DailySavings, (entry) => entry.goal)
  savingsEntries!: DailySavings[];

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
