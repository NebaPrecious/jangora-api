import { BadRequestException, Body, Controller, Delete, Get, NotFoundException, Param, Post, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';

import { FirebaseAuthGuard } from '../auth/firebase-auth.guard';
import { rejectUnknownKeys, validateUuid } from '../common/input-validators';
import { User } from '../users/entities/user.entity';
import { UsersService } from '../users/users.service';
import { CategoriesService, CustomCategoryInput } from './categories.service';
import { CUSTOM_CATEGORY_NAME_MAX_LENGTH, CUSTOM_CATEGORY_NAME_MIN_LENGTH, cleanCategoryName } from './category-names';

interface AuthenticatedRequest extends Request {
  user: DecodedIdToken;
}

const CATEGORY_KEYS = ['name', 'icon', 'color'];
const ICON_PATTERN = /^[a-z0-9-]{1,40}$/;
const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;

@Controller('categories')
@UseGuards(FirebaseAuthGuard)
export class CategoriesController {
  constructor(
    private readonly categoriesService: CategoriesService,
    private readonly usersService: UsersService,
  ) {}

  /** The user's own categories (the built-in ones are fixed in the app). */
  @Get()
  async getCategories(@Req() request: AuthenticatedRequest) {
    const user = await this.getAuthenticatedUser(request);
    return this.categoriesService.listForUser(user);
  }

  @Post()
  async createCategory(@Req() request: AuthenticatedRequest, @Body() body: Record<string, unknown>) {
    const user = await this.getAuthenticatedUser(request);
    return this.categoriesService.createForUser(user, this.validateCreateBody(body));
  }

  @Delete(':id')
  async deleteCategory(@Req() request: AuthenticatedRequest, @Param('id') id: string) {
    const user = await this.getAuthenticatedUser(request);
    return this.categoriesService.deleteForUser(user, validateUuid(id, 'Category was not found.'));
  }

  private validateCreateBody(body: Record<string, unknown> | undefined): CustomCategoryInput {
    rejectUnknownKeys(body, CATEGORY_KEYS, 'Unsupported category field was provided.');

    if (typeof body?.name !== 'string') {
      throw new BadRequestException('Give the category a name (at least 2 letters).');
    }

    const name = cleanCategoryName(body.name);

    if (name.length < CUSTOM_CATEGORY_NAME_MIN_LENGTH || CONTROL_CHARACTERS.test(name)) {
      throw new BadRequestException('Give the category a name (at least 2 letters).');
    }

    if (name.length > CUSTOM_CATEGORY_NAME_MAX_LENGTH) {
      throw new BadRequestException(`Keep the name to ${CUSTOM_CATEGORY_NAME_MAX_LENGTH} characters or fewer.`);
    }

    if (typeof body.icon !== 'string' || !ICON_PATTERN.test(body.icon)) {
      throw new BadRequestException('Please choose a valid icon.');
    }

    const input: CustomCategoryInput = { name, icon: body.icon };

    if (body.color !== undefined && body.color !== null) {
      if (typeof body.color !== 'string' || !COLOR_PATTERN.test(body.color)) {
        throw new BadRequestException('Please choose a valid colour.');
      }
      input.color = body.color.toUpperCase();
    }

    return input;
  }

  private async getAuthenticatedUser(request: AuthenticatedRequest): Promise<User> {
    const user = await this.usersService.findByFirebaseUid(request.user.uid);

    if (!user) {
      throw new NotFoundException('Authenticated user has not been synchronized.');
    }

    return user;
  }
}
