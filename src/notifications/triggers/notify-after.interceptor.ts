import { CallHandler, ExecutionContext, Injectable, Logger, NestInterceptor } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { Observable, mergeMap } from 'rxjs';

import { NOTIFY_AFTER_KEY, NotifyCheck } from '../../common/notify-after.decorator';
import { resolveTimeZone, TIME_ZONE_HEADER } from '../../common/time-zone';
import { UsersService } from '../../users/users.service';
import { BudgetAlertsService } from './budget-alerts.service';
import { SavingsAlertsService } from './savings-alerts.service';

type CheckedRequest = Request & { user?: DecodedIdToken };

/**
 * Runs the checks named by @NotifyAfter once the route has succeeded. A problem while checking is
 * logged and never turns the user's own request (saving an expense, a deposit...) into an error.
 */
@Injectable()
export class NotifyAfterInterceptor implements NestInterceptor {
  private readonly logger = new Logger(NotifyAfterInterceptor.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly usersService: UsersService,
    private readonly budgetAlerts: BudgetAlertsService,
    private readonly savingsAlerts: SavingsAlertsService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const checks = this.reflector.getAllAndOverride<NotifyCheck[] | undefined>(NOTIFY_AFTER_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!checks?.length) {
      return next.handle();
    }

    const request = context.switchToHttp().getRequest<CheckedRequest>();

    return next.handle().pipe(
      mergeMap(async (response: unknown) => {
        await this.runChecks(request, checks);
        return response;
      }),
    );
  }

  private async runChecks(request: CheckedRequest, checks: NotifyCheck[]): Promise<void> {
    try {
      const firebaseUid = request.user?.uid;
      const user = firebaseUid ? await this.usersService.findByFirebaseUid(firebaseUid) : null;

      if (!user) {
        return;
      }

      const timeZone = resolveTimeZone(request.headers[TIME_ZONE_HEADER] ?? user.lastTimeZone);

      if (checks.includes('budget')) {
        await this.budgetAlerts.check(user, timeZone);
      }

      if (checks.includes('savings')) {
        const goalId = request.params?.id;

        if (typeof goalId === 'string') {
          await this.savingsAlerts.checkGoal(user, goalId);
        }

        await this.savingsAlerts.checkStreak(user);
      }
    } catch (error) {
      this.logger.warn(`Notification checks failed: ${(error as Error).message}`);
    }
  }
}
