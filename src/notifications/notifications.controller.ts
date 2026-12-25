import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Request } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';

import { FirebaseAuthGuard } from '../auth/firebase-auth.guard';
import { rejectUnknownKeys, validateBooleanValue, validatePageNumber, validateUuid } from '../common/input-validators';
import { UserPreferencesService } from '../user-preferences/user-preferences.service';
import { User } from '../users/entities/user.entity';
import { UsersService } from '../users/users.service';
import {
  AppNotificationSettings,
  NOTIFICATION_KIND_TO_TYPE,
  NOTIFICATION_KINDS,
  NotificationKind,
  NotificationSchedule,
  NotificationSettings,
  TIME_OF_DAY_PATTERN,
  toAppNotificationSettings,
} from './notification-types';
import { NotificationsService } from './notifications.service';

const SETTINGS_KEYS = ['enabled', 'dailySpendingTime', 'dailySavingsTime', 'quietHoursEnabled', 'quietHoursStart', 'quietHoursEnd'];
const TIME_KEYS = ['dailySpendingTime', 'dailySavingsTime', 'quietHoursStart', 'quietHoursEnd'] as const;
const TIME_LABELS: Record<(typeof TIME_KEYS)[number], string> = {
  dailySpendingTime: 'Daily spending reminder time',
  dailySavingsTime: 'Daily savings nudge time',
  quietHoursStart: 'Quiet hours start',
  quietHoursEnd: 'Quiet hours end',
};

interface AuthenticatedRequest extends Request {
  user: DecodedIdToken;
}

@Controller('notifications')
@UseGuards(FirebaseAuthGuard)
export class NotificationsController {
  constructor(
    private readonly notificationsService: NotificationsService,
    private readonly usersService: UsersService,
    private readonly userPreferencesService: UserPreferencesService,
  ) {}

  /** Everything on the notification settings screen: one switch per type, reminder times and quiet hours. */
  @Get('settings')
  async getSettings(@Req() request: AuthenticatedRequest): Promise<AppNotificationSettings> {
    const user = await this.getAuthenticatedUser(request);
    const [settings, schedule] = await Promise.all([
      this.userPreferencesService.getNotificationSettingsForUser(user),
      this.userPreferencesService.getNotificationScheduleForUser(user),
    ]);

    return toAppNotificationSettings(settings, schedule);
  }

  @Put('settings')
  async updateSettings(@Req() request: AuthenticatedRequest, @Body() body: unknown): Promise<AppNotificationSettings> {
    const user = await this.getAuthenticatedUser(request);
    const saved = await this.userPreferencesService.updateNotificationPreferencesForUser(user, this.validateSettings(body));

    return toAppNotificationSettings(saved.settings, saved.schedule);
  }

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

  private validateSettings(body: unknown): {
    switches?: Partial<NotificationSettings>;
    schedule: Partial<NotificationSchedule>;
  } {
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      throw new BadRequestException('Please send your notification settings.');
    }

    const input = body as Record<string, unknown>;
    rejectUnknownKeys(input, SETTINGS_KEYS, 'Unsupported notification setting was provided.');

    const schedule: Partial<NotificationSchedule> = {};

    for (const key of TIME_KEYS) {
      const value = input[key];
      if (value === undefined) continue;

      if (typeof value !== 'string' || !TIME_OF_DAY_PATTERN.test(value.trim())) {
        throw new BadRequestException(`${TIME_LABELS[key]} must be a time like 20:00.`);
      }

      schedule[key] = value.trim();
    }

    if (input.quietHoursEnabled !== undefined) {
      schedule.quietHoursEnabled = validateBooleanValue(input.quietHoursEnabled, 'Quiet hours must be turned on or off.');
    }

    return { switches: this.validateSwitches(input.enabled), schedule };
  }

  private validateSwitches(value: unknown): Partial<NotificationSettings> | undefined {
    if (value === undefined) {
      return undefined;
    }

    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      throw new BadRequestException('Notification switches must be a list of on/off values.');
    }

    const switches: Partial<NotificationSettings> = {};

    for (const [kind, enabled] of Object.entries(value)) {
      if (!NOTIFICATION_KINDS.includes(kind as NotificationKind)) {
        throw new BadRequestException('Unsupported notification type was provided.');
      }

      switches[NOTIFICATION_KIND_TO_TYPE[kind as NotificationKind]] = validateBooleanValue(
        enabled,
        'Each notification switch must be on or off.',
      );
    }

    return switches;
  }

  private async getAuthenticatedUser(request: AuthenticatedRequest): Promise<User> {
    const user = await this.usersService.findByFirebaseUid(request.user.uid);

    if (!user) {
      throw new NotFoundException('Authenticated user has not been synchronized.');
    }

    return user;
  }
}
