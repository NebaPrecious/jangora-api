import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';

import { User } from '../../users/entities/user.entity';
import { ChatSession } from './chat-session.entity';

export interface ReceiptDraft {
  amount: string;
  currency: string;
  category: string;
  /** ISO date (YYYY-MM-DD) */
  date: string;
  note: string | null;
}

export enum ChatMessageRole {
  USER = 'user',
  BOT = 'bot',
}

@Entity('chat_messages')
@Index('IDX_chat_messages_session_created', ['sessionId', 'createdAt'])
export class ChatMessage {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @ManyToOne(() => ChatSession, { onDelete: 'CASCADE', nullable: false })
  @JoinColumn({ name: 'sessionId' })
  session!: ChatSession;

  @Column({ type: 'uuid' })
  sessionId!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE', nullable: false })
  @JoinColumn({ name: 'userId' })
  user!: User;

  @Column({ type: 'uuid' })
  userId!: string;

  @Column({ type: 'enum', enum: ChatMessageRole })
  role!: ChatMessageRole;

  @Column({ type: 'text' })
  content!: string;

  /** Expense details Claude read from a receipt photo, waiting for the user to confirm. */
  @Column({ type: 'jsonb', nullable: true })
  receipt!: ReceiptDraft | null;

  /** Set once the user saved the receipt as an expense. */
  @Column({ type: 'uuid', nullable: true })
  receiptExpenseId!: string | null;

  @CreateDateColumn()
  createdAt!: Date;
}
