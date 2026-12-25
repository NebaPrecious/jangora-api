import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { FirebaseAdminModule } from '../firebase-admin/firebase-admin.module';
import { UsersModule } from '../users/users.module';
import { Feedback } from './entities/feedback.entity';
import { SupportController } from './support.controller';
import { SupportService } from './support.service';

/** Help & support: feedback sent from the app. */
@Module({
  imports: [TypeOrmModule.forFeature([Feedback]), UsersModule, FirebaseAdminModule],
  controllers: [SupportController],
  providers: [SupportService],
})
export class SupportModule {}
