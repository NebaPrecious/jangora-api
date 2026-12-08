import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  OneToMany,
  OneToOne,
} from 'typeorm';

import { Budget } from '../../budget/entities/budget.entity';
import { ChatMessage } from '../../chatbot/entities/chat-message.entity';
import { ChatSession } from '../../chatbot/entities/chat-session.entity';
import { Expense } from '../../expenses/entities/expense.entity';
import { DailySavings } from '../../savings/entities/daily-savings.entity';
import { DailySavingsPlan } from '../../savings/entities/daily-savings-plan.entity';
import { SavingsGoal } from '../../savings/entities/savings-goal.entity';

@Entity('users')
export class User {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ unique: true })
  firebaseUid: string;

  @Column({ unique: true })
  email: string;

  @Column()
  firstName: string;

  @Column()
  lastName: string;

  @Column({ nullable: true, type: 'varchar', default: null })
  profileImageUrl: string | null;

  @Column()
  authProvider: string;

  @Column({ default: true })
  isActive: boolean;

  /** Last time zone the app reported (X-Timezone), used to send scheduled notifications at local times. */
  @Column({ type: 'varchar', length: 64, nullable: true, default: null })
  lastTimeZone: string | null;

  @OneToMany(() => Expense, (expense) => expense.user)
  expenses: Expense[];

  @OneToMany(() => SavingsGoal, (goal) => goal.user)
  savingsGoals: SavingsGoal[];

  @OneToMany(() => DailySavings, (entry) => entry.user)
  dailySavingsEntries: DailySavings[];

  @OneToOne(() => DailySavingsPlan, (plan) => plan.user)
  dailySavingsPlan: DailySavingsPlan | null;

  @OneToMany(() => Budget, (budget) => budget.user)
  budgets: Budget[];

  @OneToMany(() => ChatSession, (session) => session.user)
  chatSessions: ChatSession[];

  @OneToMany(() => ChatMessage, (message) => message.user)
  chatMessages: ChatMessage[];

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
