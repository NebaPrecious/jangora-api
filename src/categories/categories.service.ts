import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { QueryFailedError, Repository } from 'typeorm';

import { EXPENSE_CATEGORY_COLUMN_LENGTH } from '../expenses/entities/expense.entity';
import { User } from '../users/entities/user.entity';
import { categoryKey, cleanCategoryName, findBuiltInCategory, isReservedCategoryName } from './category-names';
import { CustomCategory } from './entities/custom-category.entity';

/** Colours given to custom categories, in order (same list as the app's CUSTOM_CATEGORY_COLORS). */
export const CUSTOM_CATEGORY_COLORS = ['#2A9D8F', '#C77DFF', '#E76F51', '#3A86FF', '#B5838D', '#6A994E', '#F28482', '#577590'];

/** Keeps the list usable and the table bounded. */
export const MAX_CUSTOM_CATEGORIES = 50;

export const INVALID_CATEGORY = 'Please choose a valid expense category.';

const UNIQUE_VIOLATION = '23505';

export interface CustomCategoryView {
  id: string;
  name: string;
  icon: string;
  color: string;
  createdAt: Date;
}

export interface CustomCategoryInput {
  name: string;
  icon: string;
  color?: string;
}

/** Turns a category sent by the app into the stored name; throws 400 when it is not one of the user's. */
export type CategoryResolver = (value: unknown) => string;

/** A category value as sent: text, trimmed, single spaces, not longer than the expenses column. */
export function parseCategoryText(value: unknown): string {
  if (typeof value !== 'string') {
    throw new BadRequestException(INVALID_CATEGORY);
  }

  const name = cleanCategoryName(value);

  if (!name || name.length > EXPENSE_CATEGORY_COLUMN_LENGTH) {
    throw new BadRequestException(INVALID_CATEGORY);
  }

  return name;
}

@Injectable()
export class CategoriesService {
  constructor(
    @InjectRepository(CustomCategory)
    private readonly categoriesRepository: Repository<CustomCategory>,
  ) {}

  async listForUser(user: User): Promise<CustomCategoryView[]> {
    const rows = await this.findAllForUser(user);
    return rows.map((row) => this.toView(row));
  }

  async createForUser(user: User, input: CustomCategoryInput): Promise<CustomCategoryView> {
    const existing = await this.findAllForUser(user);
    const key = categoryKey(input.name);

    if (isReservedCategoryName(input.name) || existing.some((row) => row.nameKey === key)) {
      throw new ConflictException(`You already have a "${input.name}" category.`);
    }

    if (existing.length >= MAX_CUSTOM_CATEGORIES) {
      throw new BadRequestException(`You can create up to ${MAX_CUSTOM_CATEGORIES} categories.`);
    }

    const category = this.categoriesRepository.create({
      user,
      userId: user.id,
      name: input.name,
      nameKey: key,
      icon: input.icon,
      color: input.color ?? this.nextColor(existing),
    });

    try {
      return this.toView(await this.categoriesRepository.save(category));
    } catch (error) {
      // Two requests creating the same name at once: the unique index keeps only one.
      if (error instanceof QueryFailedError && (error.driverError as { code?: string } | undefined)?.code === UNIQUE_VIOLATION) {
        throw new ConflictException(`You already have a "${input.name}" category.`);
      }
      throw error;
    }
  }

  /**
   * Deletes one of the user's categories. Expenses and budgets that use the name keep it, so past
   * spending still shows under that name; it just can no longer be picked for new expenses.
   */
  async deleteForUser(user: User, id: string): Promise<{ deleted: true }> {
    const result = await this.categoriesRepository.delete({ id, userId: user.id });

    if (!result.affected) {
      throw new NotFoundException('Category was not found.');
    }

    return { deleted: true };
  }

  /**
   * Loads the user's categories once and returns a function that maps a category sent by the app to
   * its stored name: a built-in name (any case; old names like "Food" give "Food & Drinks") or one of
   * the user's custom names (any case, stored as the user created it). Anything else is a 400.
   */
  async resolverForUser(user: User): Promise<CategoryResolver> {
    const rows = await this.findAllForUser(user);
    const custom = new Map(rows.map((row) => [row.nameKey, row.name]));

    return (value: unknown) => {
      const name = parseCategoryText(value);
      const builtIn = findBuiltInCategory(name);
      if (builtIn) return builtIn;

      const match = custom.get(categoryKey(name));
      if (match) return match;

      throw new BadRequestException(INVALID_CATEGORY);
    };
  }

  async resolveForUser(user: User, value: unknown): Promise<string> {
    const name = parseCategoryText(value);
    const builtIn = findBuiltInCategory(name);
    if (builtIn) return builtIn;

    return (await this.resolverForUser(user))(name);
  }

  private findAllForUser(user: User): Promise<CustomCategory[]> {
    return this.categoriesRepository.find({ where: { userId: user.id }, order: { createdAt: 'ASC' } });
  }

  /** The first palette colour the user's categories do not use yet, then round again. */
  private nextColor(existing: CustomCategory[]): string {
    const used = new Set(existing.map((row) => row.color.toUpperCase()));
    return CUSTOM_CATEGORY_COLORS.find((color) => !used.has(color)) ?? CUSTOM_CATEGORY_COLORS[existing.length % CUSTOM_CATEGORY_COLORS.length];
  }

  private toView(row: CustomCategory): CustomCategoryView {
    return { id: row.id, name: row.name, icon: row.icon, color: row.color, createdAt: row.createdAt };
  }
}
