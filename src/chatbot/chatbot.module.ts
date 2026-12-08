import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { BudgetModule } from '../budget/budget.module';
import { ExpensesModule } from '../expenses/expenses.module';
import { FirebaseAdminModule } from '../firebase-admin/firebase-admin.module';
import { SavingsModule } from '../savings/savings.module';
import { UsersModule } from '../users/users.module';
import { ChatbotController } from './chatbot.controller';
import { ChatbotService } from './chatbot.service';
import { ChatMessage } from './entities/chat-message.entity';
import { ChatSession } from './entities/chat-session.entity';
import { anthropicClientProvider } from './anthropic-client.provider';

@Module({
  imports: [
    TypeOrmModule.forFeature([ChatSession, ChatMessage]),
    UsersModule,
    FirebaseAdminModule,
    ExpensesModule,
    SavingsModule,
    BudgetModule,
  ],
  controllers: [ChatbotController],
  providers: [ChatbotService, anthropicClientProvider],
  exports: [ChatbotService],
})
export class ChatbotModule {}
