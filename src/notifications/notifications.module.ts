import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { FirebaseAdminModule } from '../firebase-admin/firebase-admin.module';
import { UserPreferencesModule } from '../user-preferences/user-preferences.module';
import { UsersModule } from '../users/users.module';
import { Notification } from './entities/notification.entity';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';

/** The inbox: storing, listing and reading notifications. What creates them lives in NotificationTriggersModule. */
@Module({
  imports: [TypeOrmModule.forFeature([Notification]), UsersModule, UserPreferencesModule, FirebaseAdminModule],
  controllers: [NotificationsController],
  providers: [NotificationsService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
