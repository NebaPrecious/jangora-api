import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { User } from '../users/entities/user.entity';
import { Feedback, FeedbackTopic } from './entities/feedback.entity';

export interface FeedbackInput {
  topic: FeedbackTopic;
  rating: number | null;
  message: string;
  appVersion: string;
  platform: string;
}

export interface FeedbackReceipt {
  id: string;
  receivedAt: string;
}

@Injectable()
export class SupportService {
  constructor(@InjectRepository(Feedback) private readonly feedbackRepository: Repository<Feedback>) {}

  async createFeedbackForUser(user: User, input: FeedbackInput): Promise<FeedbackReceipt> {
    const saved = await this.feedbackRepository.save(
      this.feedbackRepository.create({ userId: user.id, ...input }),
    );

    return { id: saved.id, receivedAt: saved.createdAt.toISOString() };
  }
}
