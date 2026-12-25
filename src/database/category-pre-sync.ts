import { Logger } from '@nestjs/common';
import { DataSource, DataSourceOptions } from 'typeorm';

import { LEGACY_CATEGORY_NAMES, migrateCategoryName } from '../categories/category-names';
import { EXPENSE_CATEGORY_COLUMN_LENGTH } from '../expenses/entities/expense.entity';

/**
 * Data-safe step that runs before TypeORM's `synchronize`.
 *
 * expenses.category used to be a Postgres enum with the old category names. The entity now declares
 * varchar(40). If synchronize saw the enum column it would DROP and re-ADD it, wiping every expense's
 * category, so this step converts the column in place first (keeping the data), drops the unused enum
 * type, and renames the old category names everywhere they are stored. Every statement checks the
 * current state first, so it is a no-op on a fresh database (no tables yet; synchronize creates them)
 * and on a database that was already converted. Everything runs in one transaction.
 */

/** The part of an EntityManager / QueryRunner this step needs. */
export interface SqlRunner {
  query(sql: string, parameters?: unknown[]): Promise<any>;
}

export interface CategoryPreSyncReport {
  /** The column type before the step ran (e.g. "expenses_category_enum"), or null when nothing changed. */
  convertedColumnFrom: string | null;
  droppedTypes: string[];
  renamedExpenses: number;
  renamedBudgets: number;
  renamedReceipts: number;
  renamedNotificationKeys: number;
}

type CategoryBudgetValues = Record<string, unknown>;

const LEGACY_PAIRS = Object.entries(LEGACY_CATEGORY_NAMES);
const OLD_ENUM_TYPES = ['expenses_category_enum', 'expenses_category_enum_old'];

function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

function toAmount(value: unknown): number {
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : 0;
}

/**
 * Renames old category keys in a budget's categoryBudgets ({ Food: "5000.00" } → { "Food & Drinks": "5000.00" }).
 * When both the old and the new key are present their amounts are added up. Returns null when there is
 * nothing to rename.
 */
export function renameLegacyCategoryKeys(budgets: CategoryBudgetValues | null | undefined): CategoryBudgetValues | null {
  if (!budgets || typeof budgets !== 'object' || Array.isArray(budgets)) return null;
  if (!Object.keys(budgets).some((key) => key in LEGACY_CATEGORY_NAMES)) return null;

  const renamed: CategoryBudgetValues = {};

  for (const [key, value] of Object.entries(budgets)) {
    const name = migrateCategoryName(key);

    if (name in renamed) {
      renamed[name] = (toAmount(renamed[name]) + toAmount(value)).toFixed(2);
    } else {
      renamed[name] = value;
    }
  }

  return renamed;
}

async function resolveSchema(db: SqlRunner, schema: string | undefined): Promise<string> {
  if (schema) return schema;
  const rows: { schema: string }[] = await db.query('SELECT current_schema() AS "schema"');
  return rows[0]?.schema ?? 'public';
}

async function columnInfo(db: SqlRunner, schema: string, table: string, column: string) {
  const rows: { data_type: string; udt_schema: string; udt_name: string; character_maximum_length: number | null }[] =
    await db.query(
      `SELECT data_type, udt_schema, udt_name, character_maximum_length
         FROM information_schema.columns
        WHERE table_schema = $1 AND table_name = $2 AND column_name = $3`,
      [schema, table, column],
    );
  return rows[0] ?? null;
}

async function countOf(db: SqlRunner, sql: string, parameters: unknown[]): Promise<number> {
  const rows: { count: number | string }[] = await db.query(sql, parameters);
  return Number(rows[0]?.count ?? 0);
}

export async function runCategoryPreSync(db: SqlRunner, schemaName?: string): Promise<CategoryPreSyncReport> {
  const schema = await resolveSchema(db, schemaName);
  const s = quoteIdent(schema);
  const report: CategoryPreSyncReport = {
    convertedColumnFrom: null,
    droppedTypes: [],
    renamedExpenses: 0,
    renamedBudgets: 0,
    renamedReceipts: 0,
    renamedNotificationKeys: 0,
  };

  // 1. expenses.category → varchar(40), keeping the values. Anything other than exactly varchar(40)
  //    would make synchronize drop and re-add the column.
  const category = await columnInfo(db, schema, 'expenses', 'category');
  const oldTypes = new Set(OLD_ENUM_TYPES.map((name) => `${schema}.${name}`));

  if (
    category &&
    !(category.data_type === 'character varying' && Number(category.character_maximum_length) === EXPENSE_CATEGORY_COLUMN_LENGTH)
  ) {
    report.convertedColumnFrom = category.data_type === 'USER-DEFINED' ? category.udt_name : category.data_type;
    if (category.data_type === 'USER-DEFINED') oldTypes.add(`${category.udt_schema}.${category.udt_name}`);

    await db.query(
      `ALTER TABLE ${s}."expenses" ALTER COLUMN "category" TYPE varchar(${EXPENSE_CATEGORY_COLUMN_LENGTH}) USING "category"::text`,
    );
  }

  // 2. Drop the old enum type(s) once no column uses them any more.
  for (const qualified of oldTypes) {
    const [typeSchema, typeName] = [qualified.slice(0, qualified.indexOf('.')), qualified.slice(qualified.indexOf('.') + 1)];
    const exists = await countOf(
      db,
      `SELECT count(*) AS count FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE n.nspname::text = $1::text AND t.typname::text = $2::text`,
      [typeSchema, typeName],
    );
    if (!exists) continue;

    const users = await countOf(
      db,
      `SELECT count(*) AS count FROM information_schema.columns
        WHERE udt_schema::text = $1::text AND udt_name::text IN ($2::text, '_' || $2::text)`,
      [typeSchema, typeName],
    );
    if (users) continue;

    await db.query(`DROP TYPE ${quoteIdent(typeSchema)}.${quoteIdent(typeName)}`);
    report.droppedTypes.push(qualified);
  }

  // 3. Old names in expenses. Only possible once the column is text (an enum cannot hold the new names).
  const categoryNow = await columnInfo(db, schema, 'expenses', 'category');
  if (categoryNow && categoryNow.data_type !== 'USER-DEFINED') {
    for (const [legacy, current] of LEGACY_PAIRS) {
      report.renamedExpenses += await countOf(
        db,
        `WITH changed AS (UPDATE ${s}."expenses" SET "category" = $2 WHERE "category" = $1 RETURNING 1)
         SELECT count(*) AS count FROM changed`,
        [legacy, current],
      );
    }
  }

  // 4. Old keys in budgets.categoryBudgets (amounts added up when both keys exist).
  if (await columnInfo(db, schema, 'budgets', 'categoryBudgets')) {
    const rows: { id: string; categoryBudgets: CategoryBudgetValues }[] = await db.query(
      `SELECT "id", "categoryBudgets" FROM ${s}."budgets" WHERE "categoryBudgets" ?| $1::text[]`,
      [LEGACY_PAIRS.map(([legacy]) => legacy)],
    );

    for (const row of rows) {
      const renamed = renameLegacyCategoryKeys(row.categoryBudgets);
      if (!renamed) continue;
      await db.query(`UPDATE ${s}."budgets" SET "categoryBudgets" = $1::jsonb WHERE "id" = $2`, [JSON.stringify(renamed), row.id]);
      report.renamedBudgets += 1;
    }
  }

  // 5. Scanned receipts not saved yet keep the category the model picked.
  if (await columnInfo(db, schema, 'chat_messages', 'receipt')) {
    for (const [legacy, current] of LEGACY_PAIRS) {
      report.renamedReceipts += await countOf(
        db,
        `WITH changed AS (
           UPDATE ${s}."chat_messages" SET "receipt" = jsonb_set("receipt", '{category}', to_jsonb($2::text))
            WHERE "receipt" ->> 'category' = $1 RETURNING 1)
         SELECT count(*) AS count FROM changed`,
        [legacy, current],
      );
    }
  }

  // 6. Budget alert dedupe keys ("budget:2026-12:XAF:category-Food:70"), so an alert already sent this
  //    month is not sent again under the new name. Skipped when the new key already exists.
  if (await columnInfo(db, schema, 'notifications', 'dedupeKey')) {
    for (const [legacy, current] of LEGACY_PAIRS) {
      report.renamedNotificationKeys += await countOf(
        db,
        `WITH changed AS (
           UPDATE ${s}."notifications" n SET "dedupeKey" = replace(n."dedupeKey", $1, $2)
            WHERE n."dedupeKey" LIKE $3
              AND NOT EXISTS (
                SELECT 1 FROM ${s}."notifications" m
                 WHERE m."userId" = n."userId" AND m."dedupeKey" = replace(n."dedupeKey", $1, $2))
           RETURNING 1)
         SELECT count(*) AS count FROM changed`,
        [`:category-${legacy}:`, `:category-${current}:`, `budget:%:category-${legacy}:%`],
      );
    }
  }

  return report;
}

function describe(report: CategoryPreSyncReport): string | null {
  const parts = [
    report.convertedColumnFrom ? `expenses.category ${report.convertedColumnFrom} → varchar(${EXPENSE_CATEGORY_COLUMN_LENGTH})` : '',
    report.droppedTypes.length ? `dropped type ${report.droppedTypes.join(', ')}` : '',
    report.renamedExpenses ? `${report.renamedExpenses} expense(s) renamed` : '',
    report.renamedBudgets ? `${report.renamedBudgets} budget(s) renamed` : '',
    report.renamedReceipts ? `${report.renamedReceipts} receipt(s) renamed` : '',
    report.renamedNotificationKeys ? `${report.renamedNotificationKeys} alert key(s) renamed` : '',
  ].filter(Boolean);
  return parts.length ? parts.join('; ') : null;
}

/**
 * TypeOrmModule `dataSourceFactory`: runs the category pre-sync on a short-lived connection, then
 * returns the real DataSource for Nest to initialize (which runs synchronize as before).
 */
export async function createDataSourceWithCategoryPreSync(options: DataSourceOptions): Promise<DataSource> {
  if (options.type === 'postgres') {
    const preSync = new DataSource({
      ...options,
      entities: [],
      subscribers: [],
      migrations: [],
      synchronize: false,
      migrationsRun: false,
      dropSchema: false,
    });

    await preSync.initialize();
    try {
      const report = await preSync.transaction((manager) => runCategoryPreSync(manager, options.schema));
      const summary = describe(report);
      if (summary) new Logger('CategoryPreSync').log(summary);
    } finally {
      await preSync.destroy();
    }
  }

  return new DataSource(options);
}
