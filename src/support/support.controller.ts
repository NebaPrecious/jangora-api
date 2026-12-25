import { BadRequestException, Body, Controller, NotFoundException, Post, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';

import { FirebaseAuthGuard } from '../auth/firebase-auth.guard';
import { rejectUnknownKeys, validateEnumValue } from '../common/input-validators';
import { User } from '../users/entities/user.entity';
import { UsersService } from '../users/users.service';
import { FEEDBACK_TOPICS } from './entities/feedback.entity';
import { FeedbackInput, FeedbackReceipt, SupportService } from './support.service';

interface AuthenticatedRequest extends Request {
  user: DecodedIdToken;
}

const FEEDBACK_KEYS = ['topic', 'rating', 'message', 'appVersion', 'platform'];
export const FEEDBACK_MESSAGE_MIN = 5;
export const FEEDBACK_MESSAGE_MAX = 2000;
const LABEL_MAX = 40;

@Controller('support')
@UseGuards(FirebaseAuthGuard)
export class SupportController {
  constructor(
    private readonly supportService: SupportService,
    private readonly usersService: UsersService,
  ) {}

  @Post('feedback')
  async sendFeedback(@Req() request: AuthenticatedRequest, @Body() body: unknown): Promise<FeedbackReceipt> {
    const user = await this.getAuthenticatedUser(request);
    return this.supportService.createFeedbackForUser(user, this.validateFeedback(body));
  }

  private validateFeedback(body: unknown): FeedbackInput {
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      throw new BadRequestException('Please write your feedback before sending.');
    }

    const input = body as Record<string, unknown>;
    rejectUnknownKeys(input, FEEDBACK_KEYS, 'Unsupported feedback field was provided.');

    const topic = validateEnumValue(input.topic, FEEDBACK_TOPICS, 'Please choose what your feedback is about.');

    let rating: number | null = null;
    if (input.rating !== undefined && input.rating !== null) {
      if (typeof input.rating !== 'number' || !Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) {
        throw new BadRequestException('Rating must be from 1 to 5 stars.');
      }
      rating = input.rating;
    }

    const message = typeof input.message === 'string' ? input.message.trim() : '';
    if (message.length < FEEDBACK_MESSAGE_MIN) {
      throw new BadRequestException('Please write a little more so we can help.');
    }
    if (message.length > FEEDBACK_MESSAGE_MAX) {
      throw new BadRequestException(`Please keep your feedback under ${FEEDBACK_MESSAGE_MAX} characters.`);
    }

    return {
      topic,
      rating,
      message,
      appVersion: this.label(input.appVersion, 'App version'),
      platform: this.label(input.platform, 'Platform'),
    };
  }

  /** Short device details; missing ones are stored as "unknown" rather than failing the user's message. */
  private label(value: unknown, name: string): string {
    if (value === undefined || value === null || value === '') {
      return 'unknown';
    }

    if (typeof value !== 'string') {
      throw new BadRequestException(`${name} must be text.`);
    }

    return value.trim().slice(0, LABEL_MAX) || 'unknown';
  }

  private async getAuthenticatedUser(request: AuthenticatedRequest): Promise<User> {
    const user = await this.usersService.findByFirebaseUid(request.user.uid);

    if (!user) {
      throw new NotFoundException('Authenticated user has not been synchronized.');
    }

    return user;
  }
}
