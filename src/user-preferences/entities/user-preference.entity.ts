import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  OneToOne,
  JoinColumn,
} from 'typeorm';

import { User } from '../../users/entities/user.entity';

@Entity('user_preferences')
export class UserPreference {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @OneToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user!: User;

  @Column({ type: 'text', array: true, default: () => 'ARRAY[]::text[]' })
  primaryGoals!: string[];

  @Column({ default: 'XAF' })
  preferredCurrency!: string;

  @Column({ type: 'varchar', nullable: true })
  incomeRange!: string | null;

  @Column({ type: 'text', array: true, default: () => 'ARRAY[]::text[]' })
  notificationPreferences!: string[];

  /** 'en' or 'fr'. Rows saved before language choice hold 'English'; resolveLanguage reads both. */
  @Column({ default: 'en' })
  language!: string;

  @Column({ type: 'decimal', nullable: true })
  monthlyIncome!: number;

  @Column({ nullable: true })
  primaryGoal!: string;

  @Column({ default: true })
  notificationsEnabled!: boolean;

  @Column({ default: true })
  dailyExpenseReminder!: boolean;

  @Column({ default: true })
  dailySavingsReminder!: boolean;

  @Column({ default: true })
  budgetAlertsEnabled!: boolean;

  /** On/off switch per notification type; null until the user saves their own (see resolveNotificationSettings). */
  @Column({ type: 'jsonb', nullable: true })
  notificationSettings!: Partial<Record<string, boolean>> | null;

  @Column({ nullable: true })
  quietHoursStart!: string;

  @Column({ nullable: true })
  quietHoursEnd!: string;

  /** Whether quiet hours apply (the start/end above, or 22:00-07:00 when never set). */
  @Column({ default: true })
  quietHoursEnabled!: boolean;

  /** Local time ("HH:mm") of the daily spending reminder. */
  @Column({ type: 'varchar', length: 5, default: '20:00' })
  dailySpendingTime!: string;

  /** Local time ("HH:mm") of the daily savings nudge. */
  @Column({ type: 'varchar', length: 5, default: '19:00' })
  dailySavingsTime!: string;

  @Column({ default: false })
  darkMode!: boolean;

  @Column({ default: false })
  onboardingCompleted!: boolean;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
