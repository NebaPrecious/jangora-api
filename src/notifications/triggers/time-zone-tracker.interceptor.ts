import { CallHandler, ExecutionContext, Injectable, Logger, NestInterceptor } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Request } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { Observable } from 'rxjs';
import { Repository } from 'typeorm';

import { isValidTimeZone, TIME_ZONE_HEADER } from '../../common/time-zone';
import { User } from '../../users/entities/user.entity';

type TrackedRequest = Request & { user?: DecodedIdToken };

/**
 * Remembers the time zone the app last reported for each signed-in user, so scheduled notifications
 * (which have no request to read it from) go out at the user's local time.
 */
@Injectable()
export class TimeZoneTrackerInterceptor implements NestInterceptor {
  private readonly logger = new Logger(TimeZoneTrackerInterceptor.name);
  /** What was last saved per user, so the database is only written when the zone actually changes. */
  private readonly saved = new Map<string, string>();

  constructor(@InjectRepository(User) private readonly usersRepository: Repository<User>) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<TrackedRequest>();
    const firebaseUid = request.user?.uid;
    const header = request.headers?.[TIME_ZONE_HEADER];

    if (firebaseUid && isValidTimeZone(header) && this.saved.get(firebaseUid) !== header.trim()) {
      void this.save(firebaseUid, header.trim());
    }

    return next.handle();
  }

  private async save(firebaseUid: string, timeZone: string): Promise<void> {
    try {
      await this.usersRepository.update({ firebaseUid }, { lastTimeZone: timeZone });
      this.saved.set(firebaseUid, timeZone);
    } catch (error) {
      this.logger.warn(`Could not save the user's time zone: ${(error as Error).message}`);
    }
  }
}
