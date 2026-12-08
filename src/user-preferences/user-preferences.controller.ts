import { BadRequestException, Body, Controller, Get, NotFoundException, Put, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { FirebaseAuthGuard } from '../auth/firebase-auth.guard';
import { isLanguage, LANGUAGES, resolveLanguage } from '../common/language';
import { UsersService } from '../users/users.service';
import {
  LegacyNotificationFlags,
  NOTIFICATION_TYPES,
  NotificationType,
  resolveNotificationSettings,
} from '../notifications/notification-types';
import { UpdateUserPreferencesDto } from './dto/update-user-preferences.dto';
import { UserPreferencesService } from './user-preferences.service';

interface AuthenticatedRequest extends Request {
  user: DecodedIdToken;
}

@Controller('user-preferences')
export class UserPreferencesController {
  constructor(
    private readonly userPreferencesService: UserPreferencesService,
    private readonly usersService: UsersService,
  ) {}

  @Get('me')
  @UseGuards(FirebaseAuthGuard)
  async getMyPreferences(@Req() request: AuthenticatedRequest) {
    const user = await this.getAuthenticatedUser(request);
    return this.withNotificationSettings(await this.userPreferencesService.getForUser(user));
  }

  @Put('me')
  @UseGuards(FirebaseAuthGuard)
  async updateMyPreferences(
    @Req() request: AuthenticatedRequest,
    @Body() body: UpdateUserPreferencesDto,
  ) {
    const user = await this.getAuthenticatedUser(request);
    const input = this.validateUpdateBody(body);
    return this.withNotificationSettings(await this.userPreferencesService.upsertForUser(user, input));
  }

  /** Always includes the on/off switch for every notification type, as saved or as implied by older choices. */
  private withNotificationSettings<T extends object>(preferences: T) {
    return {
      ...preferences,
      // Always 'en' or 'fr', even for rows saved before language choice (which hold "English").
      language: resolveLanguage((preferences as { language?: unknown }).language),
      notificationSettings: resolveNotificationSettings(preferences as LegacyNotificationFlags),
    };
  }

  private async getAuthenticatedUser(request: AuthenticatedRequest) {
    const user = await this.usersService.findByFirebaseUid(request.user.uid);

    if (!user) {
      throw new NotFoundException('Authenticated user has not been synchronized.');
    }

    return user;
  }

  private validateUpdateBody(body: UpdateUserPreferencesDto): UpdateUserPreferencesDto {
    const allowedKeys = [
      'primaryGoals',
      'preferredCurrency',
      'language',
      'incomeRange',
      'notificationPreferences',
      'notificationSettings',
      'onboardingCompleted',
    ];
    const unsupportedKey = Object.keys(body ?? {}).find((key) => !allowedKeys.includes(key));

    if (unsupportedKey) {
      throw new BadRequestException('Unsupported preference field was provided.');
    }

    if (
      body.primaryGoals !== undefined &&
      (!Array.isArray(body.primaryGoals) || !body.primaryGoals.every((goal) => typeof goal === 'string'))
    ) {
      throw new BadRequestException('Primary goals must be a list of text values.');
    }

    if (
      body.preferredCurrency !== undefined &&
      (typeof body.preferredCurrency !== 'string' || !body.preferredCurrency.trim())
    ) {
      throw new BadRequestException('Preferred currency is required.');
    }

    if (body.language !== undefined && !isLanguage(body.language)) {
      throw new BadRequestException(`Language must be one of: ${LANGUAGES.join(', ')}.`);
    }

    if (body.incomeRange !== undefined && body.incomeRange !== null && typeof body.incomeRange !== 'string') {
      throw new BadRequestException('Income range must be text or empty.');
    }

    if (
      body.notificationPreferences !== undefined &&
      (!Array.isArray(body.notificationPreferences) ||
        !body.notificationPreferences.every((preference) => typeof preference === 'string'))
    ) {
      throw new BadRequestException('Notification preferences must be a list of text values.');
    }

    const notificationSettings = this.validateNotificationSettings(body.notificationSettings);

    if (body.onboardingCompleted !== undefined && typeof body.onboardingCompleted !== 'boolean') {
      throw new BadRequestException('Onboarding completed must be true or false.');
    }

    return {
      primaryGoals: body.primaryGoals?.map((goal) => goal.trim()).filter(Boolean),
      preferredCurrency: body.preferredCurrency?.trim(),
      language: body.language,
      incomeRange: typeof body.incomeRange === 'string' ? body.incomeRange.trim() || null : body.incomeRange,
      notificationPreferences: body.notificationPreferences?.map((preference) => preference.trim()).filter(Boolean),
      notificationSettings,
      onboardingCompleted: body.onboardingCompleted,
    };
  }

  private validateNotificationSettings(value: unknown): Partial<Record<NotificationType, boolean>> | undefined {
    if (value === undefined) {
      return undefined;
    }

    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      throw new BadRequestException('Notification settings must be an object of on/off values.');
    }

    const settings: Partial<Record<NotificationType, boolean>> = {};

    for (const [type, enabled] of Object.entries(value)) {
      if (!NOTIFICATION_TYPES.includes(type as NotificationType)) {
        throw new BadRequestException('Unsupported notification type was provided.');
      }

      if (typeof enabled !== 'boolean') {
        throw new BadRequestException('Each notification setting must be true or false.');
      }

      settings[type as NotificationType] = enabled;
    }

    return settings;
  }
}
