import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import anthropicConfig from './config/anthropic.config';
import databaseConfig from './config/database.config';
import { createDataSourceWithCategoryPreSync } from './database/category-pre-sync';
import { CategoriesModule } from './categories/categories.module';
import { UsersModule } from './users/users.module';
import { UserPreferencesModule } from './user-preferences/user-preferences.module';
import { AuthModule } from './auth/auth.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { BalanceModule } from './balance/balance.module';
import { BudgetModule } from './budget/budget.module';
import { ChatbotModule } from './chatbot/chatbot.module';
import { ExpensesModule } from './expenses/expenses.module';
import { IncomeModule } from './income/income.module';
import { NotificationsModule } from './notifications/notifications.module';
import { NotificationTriggersModule } from './notifications/triggers/notification-triggers.module';
import { SavingsModule } from './savings/savings.module';
import { SupportModule } from './support/support.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [databaseConfig, anthropicConfig],
    }),

    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        type: 'postgres',

        host: configService.get<string>('database.host'),
        port: configService.get<number>('database.port'),

        username: configService.get<string>('database.username'),
        password: configService.get<string>('database.password'),

        database: configService.get<string>('database.database'),

        autoLoadEntities: true,
        synchronize: true,
      }),
      // Converts expenses.category to varchar and renames old category names before synchronize runs.
      dataSourceFactory: async (options) => createDataSourceWithCategoryPreSync(options!),
    }),

    UsersModule,

    UserPreferencesModule,

    AuthModule,

    ExpensesModule,

    CategoriesModule,

    SavingsModule,

    BudgetModule,

    ChatbotModule,

    IncomeModule,

    AnalyticsModule,
    BalanceModule,

    ScheduleModule.forRoot(),

    NotificationsModule,

    NotificationTriggersModule,

    SupportModule,
  ],
})
export class AppModule {}
