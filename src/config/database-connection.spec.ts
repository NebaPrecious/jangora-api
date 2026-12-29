import { DataSource, DataSourceOptions } from 'typeorm';

import { createDataSourceWithCategoryPreSync } from '../database/category-pre-sync';
import { resolveDatabaseConnection } from './database-connection';

describe('resolveDatabaseConnection', () => {
  it('uses the DB_* variables when DATABASE_URL is unset (local development)', () => {
    expect(
      resolveDatabaseConnection({
        DB_HOST: 'localhost',
        DB_PORT: '5433',
        DB_USERNAME: 'jangora',
        DB_PASSWORD: 'secret',
        DB_DATABASE: 'jangora_db',
      }),
    ).toEqual({ host: 'localhost', port: 5433, username: 'jangora', password: 'secret', database: 'jangora_db' });
  });

  it('defaults the port to 5432', () => {
    expect(resolveDatabaseConnection({ DB_HOST: 'localhost' })).toMatchObject({ port: 5432 });
  });

  it('ignores a blank DATABASE_URL', () => {
    expect(resolveDatabaseConnection({ DATABASE_URL: '  ', DB_HOST: 'localhost' })).toMatchObject({ host: 'localhost' });
  });

  it('uses DATABASE_URL with SSL for sslmode=require and removes sslmode from the URL', () => {
    const options = resolveDatabaseConnection({
      DATABASE_URL: 'postgresql://user:p%40ss@ep-cool-name.eu-central-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require',
      DB_HOST: 'localhost',
    });

    expect(options).toEqual({
      url: 'postgresql://user:p%40ss@ep-cool-name.eu-central-1.aws.neon.tech/neondb?channel_binding=require',
      ssl: { rejectUnauthorized: false },
    });
  });

  it('verifies the certificate for sslmode=verify-full', () => {
    expect(resolveDatabaseConnection({ DATABASE_URL: 'postgres://u:p@db.example.com/app?sslmode=verify-full' })).toEqual({
      url: 'postgres://u:p@db.example.com/app',
      ssl: { rejectUnauthorized: true },
    });
  });

  it('turns SSL off for sslmode=disable', () => {
    expect(resolveDatabaseConnection({ DATABASE_URL: 'postgres://u:p@db.example.com/app?sslmode=disable' })).toMatchObject({
      ssl: false,
    });
  });

  it('defaults to SSL for a remote host and no SSL for a local one when sslmode is absent', () => {
    expect(resolveDatabaseConnection({ DATABASE_URL: 'postgres://u:p@db.example.com/app' })).toMatchObject({
      ssl: { rejectUnauthorized: false },
    });
    expect(resolveDatabaseConnection({ DATABASE_URL: 'postgres://u:p@localhost:5432/app' })).toMatchObject({ ssl: false });
  });

  it('throws a clear error for an invalid DATABASE_URL', () => {
    expect(() => resolveDatabaseConnection({ DATABASE_URL: 'not a url' })).toThrow('DATABASE_URL is not a valid connection string');
  });
});

describe('category pre-sync connection', () => {
  afterEach(() => jest.restoreAllMocks());

  it('opens its short-lived connection with the same DATABASE_URL and SSL settings', async () => {
    const seen: DataSourceOptions[] = [];
    jest.spyOn(DataSource.prototype, 'initialize').mockImplementation(function (this: DataSource) {
      seen.push(this.options);
      return Promise.resolve(this);
    });
    jest.spyOn(DataSource.prototype, 'transaction').mockResolvedValue({
      convertedColumnFrom: null,
      droppedTypes: [],
      renamedExpenses: 0,
      renamedBudgets: 0,
      renamedReceipts: 0,
      renamedNotificationKeys: 0,
    });
    jest.spyOn(DataSource.prototype, 'destroy').mockResolvedValue(undefined);

    const connection = resolveDatabaseConnection({ DATABASE_URL: 'postgresql://u:p@ep-x.neon.tech/neondb?sslmode=require' });
    const dataSource = await createDataSourceWithCategoryPreSync({ type: 'postgres', ...connection, synchronize: true });

    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ url: 'postgresql://u:p@ep-x.neon.tech/neondb', ssl: { rejectUnauthorized: false }, synchronize: false });
    expect(dataSource.options).toMatchObject({ url: 'postgresql://u:p@ep-x.neon.tech/neondb', ssl: { rejectUnauthorized: false } });
  });
});
