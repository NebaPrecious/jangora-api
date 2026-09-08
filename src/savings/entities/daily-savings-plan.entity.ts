import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  OneToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

import { User } from '../../users/entities/user.entity';

@Entity('daily_savings_plans')
@Index('IDX_daily_savings_plans_user', ['userId'], { unique: true })
export class DailySavingsPlan {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @OneToOne(() => User, (user) => user.dailySavingsPlan, { onDelete: 'CASCADE', nullable: false })
  @JoinColumn({ name: 'userId' })
  user!: User;

  @Column({ type: 'uuid' })
  userId!: string;

  @Column({ default: false })
  isEnabled!: boolean;

  @Column({ type: 'numeric', precision: 14, scale: 2, default: '0.00' })
  dailyTargetAmount!: string;

  @Column({ length: 3, default: 'XAF' })
  currency!: string;

  @Column({ type: 'varchar', length: 5, nullable: true })
  reminderTime!: string | null;

  @Column({ type: 'integer', default: 0 })
  currentStreak!: number;

  @Column({ type: 'integer', default: 0 })
  longestStreak!: number;

  @Column({ type: 'date', nullable: true })
  lastSavedDate!: string | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
