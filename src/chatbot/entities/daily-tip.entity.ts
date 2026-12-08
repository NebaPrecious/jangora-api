import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique } from 'typeorm';

import { User } from '../../users/entities/user.entity';

/** One AI-written money tip per user per day, cached so Claude is called at most once a day. */
@Entity('daily_tips')
@Unique('UQ_daily_tips_user_date', ['userId', 'date'])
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

  @Column({ type: 'text' })
  content!: string;

  @CreateDateColumn()
  createdAt!: Date;
}
