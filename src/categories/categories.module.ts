import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { FirebaseAdminModule } from '../firebase-admin/firebase-admin.module';
import { UsersModule } from '../users/users.module';
import { CategoriesController } from './categories.controller';
import { CategoriesService } from './categories.service';
import { CustomCategory } from './entities/custom-category.entity';

@Module({
  imports: [TypeOrmModule.forFeature([CustomCategory]), UsersModule, FirebaseAdminModule],
  controllers: [CategoriesController],
  providers: [CategoriesService],
  exports: [CategoriesService],
})
export class CategoriesModule {}
