import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique } from 'typeorm';

import { User } from '../../users/entities/user.entity';

/**
 * One AI-written money tip per user per day and language, cached so Claude is called at most once a day
 * (once more if the user switches language that day).
 */
@Entity('daily_tips')
@Unique('UQ_daily_tips_user_date_language', ['userId', 'date', 'language'])
export class DailyTip {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE', nullable: false })
  @JoinColumn({ name: 'userId' })
  user!: User;

  @Column({ type: 'uuid' })
  userId!: string;

  /** The user's local date (YYYY-MM-DD) the tip is for. */
  @Column({ type: 'date' })
  date!: string;

  /** The language the tip is written in ('en' or 'fr'). */
  @Column({ type: 'varchar', length: 2, default: 'en' })
  language!: string;

  @Column({ type: 'text' })
  content!: string;

  @CreateDateColumn()
  createdAt!: Date;
}
