import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';

import { User } from '../../users/entities/user.entity';

export const FEEDBACK_TOPICS = ['idea', 'problem', 'praise', 'other'] as const;
export type FeedbackTopic = (typeof FEEDBACK_TOPICS)[number];

/** A message sent from the app's "Send feedback" screen. */
@Entity('feedback')
@Index('IDX_feedback_created', ['createdAt'])
export class Feedback {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE', nullable: false })
  @JoinColumn({ name: 'userId' })
  user!: User;

  @Column({ type: 'uuid' })
  userId!: string;

  @Column({ type: 'varchar', length: 16 })
  topic!: FeedbackTopic;

  /** 1-5 stars, or null when the user did not rate. */
  @Column({ type: 'smallint', nullable: true })
  rating!: number | null;

  @Column({ type: 'text' })
  message!: string;

  @Column({ type: 'varchar', length: 40 })
  appVersion!: string;

  @Column({ type: 'varchar', length: 40 })
  platform!: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}
