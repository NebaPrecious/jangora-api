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

  /** Savings streak rhythm ('daily' | 'weekly' | 'monthly'); null until the user saves a streak plan (weekly). */
  @Column({ type: 'varchar', length: 10, nullable: true })
  streakFrequency!: string | null;

  /** Optional amount the user aims to save each streak period. */
  @Column({ type: 'numeric', precision: 14, scale: 2, default: '0.00' })
  streakTargetAmount!: string;

  /** Local date the current rhythm was chosen when the user switched rhythm; the streak restarts there. */
  @Column({ type: 'date', nullable: true })
  streakStartedOn!: string | null;

  /** When each streak badge was first earned, by badge id (ISO times). Kept when the rhythm changes. */
  @Column({ type: 'jsonb', nullable: true })
  streakBadges!: Record<string, string> | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
