/**
 * Postgres connection settings, shared by every place that opens a connection (the Nest TypeORM module,
 * the category pre-sync step that runs before it, and the standalone typeOrmConfig).
 *
 * Hosted (Neon on Railway): set DATABASE_URL, e.g. postgresql://user:pass@host/db?sslmode=require.
 * Local development: leave DATABASE_URL unset and use DB_HOST / DB_PORT / DB_USERNAME / DB_PASSWORD / DB_DATABASE.
 */

type Env = Record<string, string | undefined>;

export type DatabaseSsl = false | { rejectUnauthorized: boolean };

export interface UrlConnectionOptions {
  url: string;
  ssl: DatabaseSsl;
}

export interface HostConnectionOptions {
  host?: string;
  port: number;
  username?: string;
  password?: string;
  database?: string;
}

export type DatabaseConnectionOptions = UrlConnectionOptions | HostConnectionOptions;

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/**
 * SSL settings for a DATABASE_URL, following libpq's sslmode meanings:
 * - disable → no SSL
 * - verify-ca / verify-full → SSL and the server certificate is verified
 * - require / prefer / allow / no-verify → SSL without certificate verification
 * - no sslmode → SSL without verification, except for a database on this machine (no SSL)
 */
function sslFor(sslmode: string | null, hostname: string): DatabaseSsl {
  switch (sslmode?.toLowerCase()) {
    case 'disable':
      return false;
    case 'verify-ca':
    case 'verify-full':
      return { rejectUnauthorized: true };
    case 'require':
    case 'prefer':
    case 'allow':
    case 'no-verify':
      return { rejectUnauthorized: false };
    default:
      return LOCAL_HOSTS.has(hostname) ? false : { rejectUnauthorized: false };
  }
}

/**
 * Builds the connection part of the TypeORM postgres options from the environment. DATABASE_URL wins
 * when set; otherwise the DB_* variables are used exactly as before.
 *
 * The SSL-related query parameters are taken out of the URL and turned into an explicit `ssl` option,
 * because node-postgres lets parameters in the connection string override the `ssl` option (and it
 * treats sslmode=require as verify-full, unlike libpq).
 */
export function resolveDatabaseConnection(env: Env = process.env): DatabaseConnectionOptions {
  const rawUrl = env.DATABASE_URL?.trim();

  if (rawUrl) {
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      throw new Error('DATABASE_URL is not a valid connection string (expected postgresql://user:password@host/db).');
    }

    const ssl = sslFor(parsed.searchParams.get('sslmode'), parsed.hostname);
    for (const param of ['sslmode', 'ssl', 'uselibpqcompat']) parsed.searchParams.delete(param);

    return { url: parsed.toString(), ssl };
  }

  return {
    host: env.DB_HOST,
    port: parseInt(env.DB_PORT || '5432', 10),
    username: env.DB_USERNAME,
    password: env.DB_PASSWORD,
    database: env.DB_DATABASE,
  };
}
