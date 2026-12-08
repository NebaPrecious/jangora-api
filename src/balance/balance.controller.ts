import { Controller, Get, NotFoundException, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';

import { FirebaseAuthGuard } from '../auth/firebase-auth.guard';
import { UserTimeZone } from '../common/time-zone';
import { UsersService } from '../users/users.service';
import { BalanceService } from './balance.service';

interface AuthenticatedRequest extends Request {
  user: DecodedIdToken;
}

@Controller('balance')
@UseGuards(FirebaseAuthGuard)
export class BalanceController {
  constructor(
    private readonly balanceService: BalanceService,
    private readonly usersService: UsersService,
  ) {}

  @Get()
  async getBalance(@Req() request: AuthenticatedRequest, @UserTimeZone() timeZone: string) {
    const user = await this.usersService.findByFirebaseUid(request.user.uid);

    if (!user) {
      throw new NotFoundException('Authenticated user has not been synchronized.');
    }

    return this.balanceService.getOverviewForUser(user, new Date(), timeZone);
  }
}
