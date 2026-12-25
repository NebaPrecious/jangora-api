import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { FirebaseAdminModule } from '../firebase-admin/firebase-admin.module';
import { UserPreferencesModule } from '../user-preferences/user-preferences.module';
import { UsersModule } from '../users/users.module';
import { DailySavings } from './entities/daily-savings.entity';
import { DailySavingsPlan } from './entities/daily-savings-plan.entity';
import { SavingsGoal } from './entities/savings-goal.entity';
import { SavingsController } from './savings.controller';
import { SavingsService } from './savings.service';
import { StreakService } from './streak.service';

@Module({
  imports: [TypeOrmModule.forFeature([SavingsGoal, DailySavings, DailySavingsPlan]), UsersModule, UserPreferencesModule, FirebaseAdminModule],
  controllers: [SavingsController],
  providers: [SavingsService, StreakService],
  exports: [SavingsService, StreakService],
})
export class SavingsModule {}
