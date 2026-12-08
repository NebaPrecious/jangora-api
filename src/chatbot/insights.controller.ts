import { BadRequestException, Controller, Get, NotFoundException, Query, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';

import { FirebaseAuthGuard } from '../auth/firebase-auth.guard';
import { UserTimeZone } from '../common/time-zone';
import { UsersService } from '../users/users.service';
import { DailyTipService } from './daily-tip.service';

interface AuthenticatedRequest extends Request {
  user: DecodedIdToken;
}

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

@Controller('insights')
@UseGuards(FirebaseAuthGuard)
export class InsightsController {
  constructor(
    private readonly dailyTipService: DailyTipService,
    private readonly usersService: UsersService,
  ) {}

  /** `date` is the user's local date (YYYY-MM-DD), so "today" follows their time zone. */
  @Get('daily-tip')
  async getDailyTip(
    @Req() request: AuthenticatedRequest,
    @Query('date') date: unknown,
    @UserTimeZone() timeZone: string,
  ) {
    const user = await this.usersService.findByFirebaseUid(request.user.uid);

    if (!user) {
      throw new NotFoundException('Authenticated user has not been synchronized.');
    }

    return this.dailyTipService.getTipForUser(user, this.validateLocalDate(date), timeZone);
  }

  private validateLocalDate(value: unknown): string {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      throw new BadRequestException('Please provide the date as YYYY-MM-DD.');
    }

    const time = new Date(`${value}T12:00:00Z`).getTime();

    // Time zones range from UTC-12 to UTC+14, so a real local "today" is within ~1 day of server time.
    if (Number.isNaN(time) || Math.abs(time - Date.now()) > 2 * ONE_DAY_MS) {
      throw new BadRequestException('Please provide today\'s date.');
    }

    return value;
  }
}
