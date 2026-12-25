import {
  BUILT_IN_CATEGORIES,
  cleanCategoryName,
  findBuiltInCategory,
  isReservedCategoryName,
  migrateCategoryName,
} from './category-names';

describe('category names', () => {
  it("matches the app's built-in list, in order", () => {
    expect(BUILT_IN_CATEGORIES).toEqual([
      'Food & Drinks',
      'Shopping',
      'Housing',
      'Vehicle',
      'Transportation',
      'Life & Entertainment',
      'Communication',
      'Investments',
      'Financial expenses',
      'Health',
      'Other',
    ]);
  });

  it('cleans names like the app does', () => {
    expect(cleanCategoryName('  School \t  fees ')).toBe('School fees');
  });

  it('finds built-in names ignoring case and spacing, and reads old names as new ones', () => {
    expect(findBuiltInCategory('food & DRINKS')).toBe('Food & Drinks');
    expect(findBuiltInCategory(' financial   expenses ')).toBe('Financial expenses');
    expect(findBuiltInCategory('food')).toBe('Food & Drinks');
    expect(findBuiltInCategory('Bills')).toBe('Housing');
    expect(findBuiltInCategory('Entertainment')).toBe('Life & Entertainment');
    expect(findBuiltInCategory('transport')).toBe('Transportation');
    expect(findBuiltInCategory('School fees')).toBeNull();
  });

  it('reserves built-in and old names for custom categories', () => {
    expect(isReservedCategoryName('HEALTH')).toBe(true);
    expect(isReservedCategoryName('Food')).toBe(true);
    expect(isReservedCategoryName('Church')).toBe(false);
  });

  it('renames only exact old stored names', () => {
    expect(migrateCategoryName('Food')).toBe('Food & Drinks');
    expect(migrateCategoryName('Health')).toBe('Health');
    expect(migrateCategoryName('Church')).toBe('Church');
  });
});
