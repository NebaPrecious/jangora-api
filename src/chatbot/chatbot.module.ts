import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { BalanceModule } from '../balance/balance.module';
import { BudgetModule } from '../budget/budget.module';
import { CategoriesModule } from '../categories/categories.module';
import { ExpensesModule } from '../expenses/expenses.module';
import { FirebaseAdminModule } from '../firebase-admin/firebase-admin.module';
import { SavingsModule } from '../savings/savings.module';
import { UserPreferencesModule } from '../user-preferences/user-preferences.module';
import { UsersModule } from '../users/users.module';
import { anthropicClientProvider } from './anthropic-client.provider';
import { ChatbotController } from './chatbot.controller';
import { ChatbotService } from './chatbot.service';
import { DailyTipService } from './daily-tip.service';
import { ChatMessage } from './entities/chat-message.entity';
import { ChatSession } from './entities/chat-session.entity';
import { DailyTip } from './entities/daily-tip.entity';
import { FinancialContextService } from './financial-context.service';
import { InsightsController } from './insights.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([ChatSession, ChatMessage, DailyTip]),
    UsersModule,
    UserPreferencesModule,
    FirebaseAdminModule,
    ExpensesModule,
    SavingsModule,
    BudgetModule,
    BalanceModule,
    CategoriesModule,
  ],
  controllers: [ChatbotController, InsightsController],
  providers: [ChatbotService, DailyTipService, FinancialContextService, anthropicClientProvider],
  exports: [ChatbotService],
})
export class ChatbotModule {}
