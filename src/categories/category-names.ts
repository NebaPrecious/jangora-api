import { ExpenseCategory } from '../expenses/entities/expense.entity';

/** The built-in categories, in the order the app shows them. */
export const BUILT_IN_CATEGORIES: readonly ExpenseCategory[] = Object.values(ExpenseCategory);

/**
 * Category names used before the current list, mapped to their new name (same map as the app's
 * LEGACY_CATEGORIES). Stored data is renamed at startup (src/database/category-pre-sync.ts), and
 * an old name sent by an older client is read as the new one.
 */
export const LEGACY_CATEGORY_NAMES: Readonly<Record<string, ExpenseCategory>> = {
  Food: ExpenseCategory.FOOD_AND_DRINKS,
  Transport: ExpenseCategory.TRANSPORTATION,
  Bills: ExpenseCategory.HOUSING,
  Entertainment: ExpenseCategory.LIFE_AND_ENTERTAINMENT,
};

export const CUSTOM_CATEGORY_NAME_MIN_LENGTH = 2;
export const CUSTOM_CATEGORY_NAME_MAX_LENGTH = 24;

/** Trims and collapses inner whitespace, like the app does before sending a name. */
export function cleanCategoryName(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

/** Case-insensitive comparison key for a category name. */
export function categoryKey(value: string): string {
  return cleanCategoryName(value).toLowerCase();
}

const BUILT_IN_BY_KEY = new Map<string, ExpenseCategory>([
  ...BUILT_IN_CATEGORIES.map((name) => [categoryKey(name), name] as const),
  ...Object.entries(LEGACY_CATEGORY_NAMES).map(([legacy, name]) => [categoryKey(legacy), name] as const),
]);

/**
 * The built-in category `value` names, ignoring case and extra spaces; old names ("Food") give the
 * new one ("Food & Drinks"). Null when it is not a built-in name.
 */
export function findBuiltInCategory(value: string): ExpenseCategory | null {
  return BUILT_IN_BY_KEY.get(categoryKey(value)) ?? null;
}

/** True when `value` is a built-in or old built-in name, so a custom category may not use it. */
export function isReservedCategoryName(value: string): boolean {
  return findBuiltInCategory(value) !== null;
}

/** The current name for a stored category: old built-in names are renamed, anything else is kept. */
export function migrateCategoryName(value: string): string {
  return LEGACY_CATEGORY_NAMES[value] ?? value;
}
