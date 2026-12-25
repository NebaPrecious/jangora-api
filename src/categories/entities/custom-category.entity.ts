import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';

import { User } from '../../users/entities/user.entity';

/** An expense category a user created ("School fees", "Church"…), next to the built-in ones. */
@Entity('custom_categories')
// One category per name per user, ignoring case: nameKey is the lower-cased name.
@Index('UQ_custom_categories_user_name', ['userId', 'nameKey'], { unique: true })
export class CustomCategory {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE', nullable: false })
  @JoinColumn({ name: 'userId' })
  user!: User;

  @Column({ type: 'uuid' })
  userId!: string;

  /** As the user typed it (trimmed, single spaces). This exact text is stored on expenses and budgets. */
  @Column({ type: 'varchar', length: 24 })
  name!: string;

  /** Lower-cased name, for the case-insensitive unique index. Not sent to the app. */
  @Column({ type: 'varchar', length: 24 })
  nameKey!: string;

  /** Ionicon name, e.g. "school-outline". */
  @Column({ type: 'varchar', length: 40 })
  icon!: string;

  /** #RRGGBB */
  @Column({ type: 'varchar', length: 7 })
  color!: string;

  @CreateDateColumn()
  createdAt!: Date;
}
