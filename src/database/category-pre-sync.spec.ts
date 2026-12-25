import { renameLegacyCategoryKeys, runCategoryPreSync, SqlRunner } from './category-pre-sync';

type Column = { data_type: string; udt_schema: string; udt_name: string; character_maximum_length: number | null };

/**
 * A fake database that answers the pre-sync's queries from a small in-memory state and records every
 * statement, so the tests can check which changes would run.
 */
function fakeDatabase(state: {
  expensesCategory?: Column | null;
  tables?: string[];
  enumTypes?: string[];
  enumUsers?: number;
  budgets?: { id: string; categoryBudgets: Record<string, unknown> }[];
}) {
  const statements: { sql: string; parameters?: unknown[] }[] = [];
  let category = state.expensesCategory ?? null;
  const tables = new Set(state.tables ?? []);
  const enumTypes = new Set(state.enumTypes ?? []);

  const db: SqlRunner = {
    query: jest.fn(async (sql: string, parameters?: unknown[]) => {
      statements.push({ sql, parameters });

      if (sql.includes('current_schema()')) return [{ schema: 'public' }];
      if (sql.includes('FROM information_schema.columns') && sql.includes('column_name = $3')) {
        const [, table, column] = parameters as string[];
        if (table === 'expenses' && column === 'category') return category ? [category] : [];
        return tables.has(`${table}.${column}`) ? [{ data_type: 'jsonb' }] : [];
      }
      if (sql.startsWith('ALTER TABLE')) {
        category = { data_type: 'character varying', udt_schema: 'pg_catalog', udt_name: 'varchar', character_maximum_length: 40 };
        return [];
      }
      if (sql.includes('FROM pg_type')) return [{ count: enumTypes.has((parameters as string[])[1]) ? 1 : 0 }];
      if (sql.includes('FROM information_schema.columns') && sql.includes('udt_name')) return [{ count: state.enumUsers ?? 0 }];
      if (sql.startsWith('DROP TYPE')) return [];
      if (sql.includes('FROM "public"."budgets" WHERE')) return state.budgets ?? [];
      if (sql.includes('WITH changed AS')) return [{ count: '1' }];
      return [];
    }),
  };

  return { db, statements, ran: (fragment: string) => statements.filter((entry) => entry.sql.includes(fragment)) };
}

const enumColumn: Column = { data_type: 'USER-DEFINED', udt_schema: 'public', udt_name: 'expenses_category_enum', character_maximum_length: null };

describe('category pre-sync', () => {
  describe('renameLegacyCategoryKeys', () => {
    it('renames old keys and keeps the rest', () => {
      expect(renameLegacyCategoryKeys({ Food: '5000.00', Bills: '3000.00', Entertainment: '1.00', Transport: '2.00', Health: '9.00' })).toEqual({
        'Food & Drinks': '5000.00',
        Housing: '3000.00',
        'Life & Entertainment': '1.00',
        Transportation: '2.00',
        Health: '9.00',
      });
    });

    it('adds up the amounts when the old and the new key are both there', () => {
      expect(renameLegacyCategoryKeys({ 'Food & Drinks': '50.50', Food: '100.00' })).toEqual({ 'Food & Drinks': '150.50' });
      expect(renameLegacyCategoryKeys({ Food: '100', 'Food & Drinks': 0.5 })).toEqual({ 'Food & Drinks': '100.50' });
    });

    it('returns null when there is nothing to rename', () => {
      expect(renameLegacyCategoryKeys({})).toBeNull();
      expect(renameLegacyCategoryKeys({ 'Food & Drinks': '1.00', Church: '2.00' })).toBeNull();
      expect(renameLegacyCategoryKeys(null)).toBeNull();
      expect(renameLegacyCategoryKeys([] as any)).toBeNull();
    });
  });

  it('does nothing on a fresh database (no tables yet)', async () => {
    const { db, ran } = fakeDatabase({});

    await expect(runCategoryPreSync(db)).resolves.toEqual({
      convertedColumnFrom: null,
      droppedTypes: [],
      renamedExpenses: 0,
      renamedBudgets: 0,
      renamedReceipts: 0,
      renamedNotificationKeys: 0,
    });
    expect(ran('ALTER TABLE')).toHaveLength(0);
    expect(ran('UPDATE')).toHaveLength(0);
    expect(ran('DROP TYPE')).toHaveLength(0);
  });

  it('converts the old enum column in place, drops the enum, and renames old names', async () => {
    const { db, ran } = fakeDatabase({
      expensesCategory: enumColumn,
      enumTypes: ['expenses_category_enum'],
      tables: ['budgets.categoryBudgets', 'chat_messages.receipt', 'notifications.dedupeKey'],
      budgets: [
        { id: 'b1', categoryBudgets: { Food: '100.00', 'Food & Drinks': '1.00', Other: '0.00' } },
        { id: 'b2', categoryBudgets: { Health: '1.00' } },
      ],
    });

    const report = await runCategoryPreSync(db);

    expect(ran('ALTER TABLE')).toEqual([
      { sql: 'ALTER TABLE "public"."expenses" ALTER COLUMN "category" TYPE varchar(40) USING "category"::text', parameters: undefined },
    ]);
    expect(ran('DROP TYPE').map((entry) => entry.sql)).toEqual(['DROP TYPE "public"."expenses_category_enum"']);

    // Old → new for every stored place, with the expense rename after the column became text.
    const expenseUpdates = ran('UPDATE "public"."expenses"');
    expect(expenseUpdates.map((entry) => entry.parameters)).toEqual([
      ['Food', 'Food & Drinks'],
      ['Transport', 'Transportation'],
      ['Bills', 'Housing'],
      ['Entertainment', 'Life & Entertainment'],
    ]);
    expect(ran('UPDATE "public"."budgets"')).toEqual([
      { sql: expect.any(String), parameters: [JSON.stringify({ 'Food & Drinks': '101.00', Other: '0.00' }), 'b1'] },
    ]);
    expect(ran('UPDATE "public"."chat_messages"')).toHaveLength(4);
    expect(ran('UPDATE "public"."notifications"')[0].parameters).toEqual([
      ':category-Food:',
      ':category-Food & Drinks:',
      'budget:%:category-Food:%',
    ]);

    expect(report).toEqual({
      convertedColumnFrom: 'expenses_category_enum',
      droppedTypes: ['public.expenses_category_enum'],
      renamedExpenses: 4,
      renamedBudgets: 1,
      renamedReceipts: 4,
      renamedNotificationKeys: 4,
    });
  });

  it('leaves an already converted varchar(40) column alone', async () => {
    const { db, ran } = fakeDatabase({
      expensesCategory: { data_type: 'character varying', udt_schema: 'pg_catalog', udt_name: 'varchar', character_maximum_length: 40 },
    });

    const report = await runCategoryPreSync(db);

    expect(ran('ALTER TABLE')).toHaveLength(0);
    expect(report.convertedColumnFrom).toBeNull();
  });

  it('resizes a varchar of another length, which synchronize would otherwise drop and re-add', async () => {
    const { db, ran } = fakeDatabase({
      expensesCategory: { data_type: 'character varying', udt_schema: 'pg_catalog', udt_name: 'varchar', character_maximum_length: 255 },
    });

    await runCategoryPreSync(db);

    expect(ran('ALTER TABLE')).toHaveLength(1);
  });

  it('keeps the enum type while another column still uses it', async () => {
    const { db, ran } = fakeDatabase({ expensesCategory: enumColumn, enumTypes: ['expenses_category_enum'], enumUsers: 1 });

    await runCategoryPreSync(db);

    expect(ran('DROP TYPE')).toHaveLength(0);
  });

  it('uses the schema from the TypeORM options when one is set', async () => {
    const { db, ran } = fakeDatabase({ expensesCategory: enumColumn });

    await runCategoryPreSync(db, 'app');

    expect(ran('current_schema()')).toHaveLength(0);
    expect(ran('ALTER TABLE "app"."expenses"')).toHaveLength(1);
  });
});
