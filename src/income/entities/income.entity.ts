import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

import { User } from '../../users/entities/user.entity';

export enum IncomeSource {
  SALARY = 'Salary',
  BUSINESS = 'Business',
  FREELANCE = 'Freelance',
  GIFT = 'Gift',
  OTHER = 'Other',
}

export enum IncomeRecurrenceType {
  DAILY = 'Daily',
  WEEKLY = 'Weekly',
  MONTHLY = 'Monthly',
}

@Entity('incomes')
@Index('IDX_incomes_user_date', ['userId', 'date'])
export class Income {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE', nullable: false })
  @JoinColumn({ name: 'userId' })
  user!: User;

  @Column({ type: 'uuid' })
  userId!: string;

  @Column({ type: 'numeric', precision: 14, scale: 2 })
  amount!: string;

  @Column({ length: 3 })
  currency!: string;

  @Column({ type: 'enum', enum: IncomeSource })
  source!: IncomeSource;

  @Column({ type: 'timestamptz' })
  date!: Date;

  @Column({ type: 'varchar', length: 240, nullable: true })
  note!: string | null;

  /** Label only: nothing repeats automatically yet. */
  @Column({ default: false })
  isRecurring!: boolean;

  @Column({ type: 'enum', enum: IncomeRecurrenceType, nullable: true })
  recurrenceType!: IncomeRecurrenceType | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
