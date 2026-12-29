import { TypeOrmModuleOptions } from '@nestjs/typeorm';

import { resolveDatabaseConnection } from '../config/database-connection';

export const typeOrmConfig: TypeOrmModuleOptions = {
  type: 'postgres',
  // DATABASE_URL when set (hosted), otherwise the DB_* variables (local).
  ...resolveDatabaseConnection(process.env),

  autoLoadEntities: true,

  synchronize: true,
};
