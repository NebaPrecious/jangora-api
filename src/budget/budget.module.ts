import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { CategoriesModule } from '../categories/categories.module';
import { ExpensesModule } from '../expenses/expenses.module';
import { FirebaseAdminModule } from '../firebase-admin/firebase-admin.module';
import { UserPreferencesModule } from '../user-preferences/user-preferences.module';
import { UsersModule } from '../users/users.module';
import { BudgetCarryOverService } from './budget-carry-over.service';
import { BudgetReportsService } from './budget-reports.service';
import { BudgetController } from './budget.controller';
import { BudgetService } from './budget.service';
import { DailySavings } from '../savings/entities/daily-savings.entity';
import { Budget } from './entities/budget.entity';

@Module({
  imports: [TypeOrmModule.forFeature([Budget, DailySavings]), UsersModule, FirebaseAdminModule, ExpensesModule, UserPreferencesModule, CategoriesModule],
  controllers: [BudgetController],
  providers: [BudgetService, BudgetCarryOverService, BudgetReportsService],
  exports: [BudgetService],
})
export class BudgetModule {}
