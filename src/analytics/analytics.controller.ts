import { BadRequestException, Controller, Get, NotFoundException, Query, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';

import { FirebaseAuthGuard } from '../auth/firebase-auth.guard';
import { UserTimeZone } from '../common/time-zone';
import { UsersService } from '../users/users.service';
import { isAnalyticsPeriod } from './analytics-periods';
import { AnalyticsService } from './analytics.service';

interface AuthenticatedRequest extends Request {
  user: DecodedIdToken;
}

@Controller('analytics')
@UseGuards(FirebaseAuthGuard)
export class AnalyticsController {
  constructor(
    private readonly analyticsService: AnalyticsService,
    private readonly usersService: UsersService,
  ) {}

  /** Spending charts for today, this week or this month (default), in the user's preferred currency. */
  @Get('expenses')
  async getExpenseAnalytics(
    @Req() request: AuthenticatedRequest,
    @UserTimeZone() timeZone: string,
    @Query('period') period?: string,
  ) {
    if (period !== undefined && !isAnalyticsPeriod(period)) {
      throw new BadRequestException('period must be day, week or month.');
    }

    const user = await this.requireUser(request);
    return this.analyticsService.getExpenseAnalytics(user, period ?? 'month', new Date(), timeZone);
  }

  @Get('savings')
  async getSavingsAnalytics(@Req() request: AuthenticatedRequest, @UserTimeZone() timeZone: string) {
    const user = await this.requireUser(request);
    return this.analyticsService.getSavingsAnalytics(user, new Date(), timeZone);
  }

  private async requireUser(request: AuthenticatedRequest) {
    const user = await this.usersService.findByFirebaseUid(request.user.uid);

    if (!user) {
      throw new NotFoundException('Authenticated user has not been synchronized.');
    }

    return user;
  }
}
