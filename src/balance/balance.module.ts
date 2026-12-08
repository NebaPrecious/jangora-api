import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { Expense } from '../expenses/entities/expense.entity';
import { FirebaseAdminModule } from '../firebase-admin/firebase-admin.module';
import { Income } from '../income/entities/income.entity';
import { DailySavings } from '../savings/entities/daily-savings.entity';
import { SavingsGoal } from '../savings/entities/savings-goal.entity';
import { UserPreferencesModule } from '../user-preferences/user-preferences.module';
import { UsersModule } from '../users/users.module';
import { BalanceController } from './balance.controller';
import { BalanceService } from './balance.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Income, Expense, SavingsGoal, DailySavings]),
    UsersModule,
    UserPreferencesModule,
    FirebaseAdminModule,
  ],
  controllers: [BalanceController],
  providers: [BalanceService],
  exports: [BalanceService],
})
export class BalanceModule {}
