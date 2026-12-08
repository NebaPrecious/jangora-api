import { Controller, Get, HttpCode, HttpStatus, NotFoundException, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';

import { FirebaseAuthGuard } from '../auth/firebase-auth.guard';
import { validatePageNumber, validateUuid } from '../common/input-validators';
import { User } from '../users/entities/user.entity';
import { UsersService } from '../users/users.service';
import { NotificationsService } from './notifications.service';

interface AuthenticatedRequest extends Request {
  user: DecodedIdToken;
}

@Controller('notifications')
@UseGuards(FirebaseAuthGuard)
export class NotificationsController {
  constructor(
    private readonly notificationsService: NotificationsService,
    private readonly usersService: UsersService,
  ) {}

  @Get()
  async list(@Req() request: AuthenticatedRequest, @Query('page') page?: unknown, @Query('limit') limit?: unknown) {
    const user = await this.getAuthenticatedUser(request);

    return this.notificationsService.findForUser(
      user,
      validatePageNumber(page, 1, 1, 10_000),
      validatePageNumber(limit, 30, 1, 100),
    );
  }

  @Get('unread-count')
  async unreadCount(@Req() request: AuthenticatedRequest) {
    const user = await this.getAuthenticatedUser(request);
    return { unreadCount: await this.notificationsService.countUnread(user) };
  }

  @Post('read-all')
  @HttpCode(HttpStatus.OK)
  async markAllRead(@Req() request: AuthenticatedRequest) {
    const user = await this.getAuthenticatedUser(request);
    return this.notificationsService.markAllReadForUser(user);
  }

  @Post(':id/read')
  @HttpCode(HttpStatus.OK)
  async markRead(@Req() request: AuthenticatedRequest, @Param('id') id: string) {
    const user = await this.getAuthenticatedUser(request);
    return this.notificationsService.markReadForUser(user, validateUuid(id, 'Notification was not found.'));
  }

  private async getAuthenticatedUser(request: AuthenticatedRequest): Promise<User> {
    const user = await this.usersService.findByFirebaseUid(request.user.uid);

    if (!user) {
      throw new NotFoundException('Authenticated user has not been synchronized.');
    }

    return user;
  }
}
