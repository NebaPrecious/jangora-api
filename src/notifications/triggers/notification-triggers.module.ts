import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';

import { BudgetModule } from '../../budget/budget.module';
import { Expense } from '../../expenses/entities/expense.entity';
import { Income } from '../../income/entities/income.entity';
import { DailySavingsPlan } from '../../savings/entities/daily-savings-plan.entity';
import { DailySavings } from '../../savings/entities/daily-savings.entity';
import { SavingsGoal } from '../../savings/entities/savings-goal.entity';
import { UserPreferencesModule } from '../../user-preferences/user-preferences.module';
import { User } from '../../users/entities/user.entity';
import { UsersModule } from '../../users/users.module';
import { NotificationsModule } from '../notifications.module';
import { BudgetAlertsService } from './budget-alerts.service';
import { NotificationSchedulerService } from './notification-scheduler.service';
import { NotifyAfterInterceptor } from './notify-after.interceptor';
import { PeriodSummaryService } from './period-summary.service';
import { SavingsAlertsService } from './savings-alerts.service';
import { TimeZoneTrackerInterceptor } from './time-zone-tracker.interceptor';

/**
 * Decides when notifications are created: after expenses, budgets and savings change (see
 * @NotifyAfter), and on a timer for reminders and reports. It sits above the feature modules so
 * none of them has to depend on notifications.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([User, Expense, Income, DailySavings, DailySavingsPlan, SavingsGoal]),
    NotificationsModule,
    BudgetModule,
    UsersModule,
    UserPreferencesModule,
  ],
  providers: [
    BudgetAlertsService,
    SavingsAlertsService,
    PeriodSummaryService,
    NotificationSchedulerService,
    { provide: APP_INTERCEPTOR, useClass: TimeZoneTrackerInterceptor },
    { provide: APP_INTERCEPTOR, useClass: NotifyAfterInterceptor },
  ],
})
export class NotificationTriggersModule {}
