import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique } from 'typeorm';

import { User } from '../../users/entities/user.entity';
import { NotificationType } from '../notification-types';

/**
 * One message in a user's inbox.
 * `dedupeKey` makes each event notify once (for example "budget:2026-12:total:90"), even if the check runs again.
 */
@Entity('notifications')
@Unique('UQ_notifications_user_dedupe', ['userId', 'dedupeKey'])
@Index('IDX_notifications_user_created', ['userId', 'createdAt'])
export class Notification {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE', nullable: false })
  @JoinColumn({ name: 'userId' })
  user!: User;

  @Column({ type: 'uuid' })
  userId!: string;

  @Column({ type: 'varchar', length: 40 })
  type!: NotificationType;

  @Column({ type: 'varchar', length: 120 })
  title!: string;

  @Column({ type: 'text' })
  body!: string;

  /** App screen to open when the notification is tapped, e.g. "/budget". */
  @Column({ type: 'varchar', length: 120, nullable: true })
  route!: string | null;

  @Column({ type: 'varchar', length: 160 })
  dedupeKey!: string;

  @Column({ type: 'timestamptz', nullable: true })
  readAt!: Date | null;

  @CreateDateColumn()
  createdAt!: Date;
}
