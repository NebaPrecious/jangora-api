import { BadRequestException, Body, Controller, Delete, Get, NotFoundException, Param, Post, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';

import { FirebaseAuthGuard } from '../auth/firebase-auth.guard';
import { User } from '../users/entities/user.entity';
import { UsersService } from '../users/users.service';
import { ChatbotService } from './chatbot.service';
import type { SendMessageDto } from './dto/send-message.dto';

interface AuthenticatedRequest extends Request {
  user: DecodedIdToken;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

@Controller('chat')
@UseGuards(FirebaseAuthGuard)
export class ChatbotController {
  constructor(
    private readonly chatbotService: ChatbotService,
    private readonly usersService: UsersService,
  ) {}

  @Post('sessions')
  async createSession(@Req() request: AuthenticatedRequest) {
    const user = await this.getAuthenticatedUser(request);
    return this.chatbotService.createSessionForUser(user);
  }

  @Get('sessions')
  async listSessions(@Req() request: AuthenticatedRequest) {
    const user = await this.getAuthenticatedUser(request);
    return this.chatbotService.listSessionsForUser(user);
  }

  @Get('sessions/:id')
  async getSession(@Req() request: AuthenticatedRequest, @Param('id') id: string) {
    const user = await this.getAuthenticatedUser(request);
    return this.chatbotService.getSessionForUser(user, this.validateId(id));
  }

  @Delete('sessions/:id')
  async deleteSession(@Req() request: AuthenticatedRequest, @Param('id') id: string) {
    const user = await this.getAuthenticatedUser(request);
    await this.chatbotService.deleteSessionForUser(user, this.validateId(id));
    return { message: 'Chat session deleted successfully.' };
  }

  @Post('sessions/:id/messages')
  async sendMessage(@Req() request: AuthenticatedRequest, @Param('id') id: string, @Body() body: SendMessageDto) {
    const user = await this.getAuthenticatedUser(request);
    return this.chatbotService.sendMessageForUser(user, this.validateId(id), this.validateContent(body.content));
  }

  private async getAuthenticatedUser(request: AuthenticatedRequest): Promise<User> {
    const user = await this.usersService.findByFirebaseUid(request.user.uid);

    if (!user) {
      throw new NotFoundException('Authenticated user has not been synchronized.');
    }

    return user;
  }

  private validateId(id: string): string {
    if (!UUID_PATTERN.test(id)) {
      throw new NotFoundException('Chat session was not found.');
    }

    return id;
  }

  private validateContent(value: unknown): string {
    if (typeof value !== 'string') {
      throw new BadRequestException('Please enter a message.');
    }

    const content = value.trim();

    if (!content) {
      throw new BadRequestException('Please enter a message.');
    }

    if (content.length > 2000) {
      throw new BadRequestException('Message must be 2000 characters or fewer.');
    }

    return content;
  }
}
