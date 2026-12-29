/** Origins that are always allowed: any local dev server port and the native app shells. */
export const BASE_CORS_ORIGINS: (string | RegExp)[] = [
  // Any local dev server port (ng serve falls back to 4201, 4202… when 4200 is busy).
  /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/,
  'capacitor://localhost',
  'ionic://localhost',
];

/**
 * Parses ALLOWED_ORIGINS, a comma-separated list of exact origins such as
 * "https://jangora.app,https://www.jangora.app". Entries are trimmed, a trailing slash is dropped
 * (browsers never send one in the Origin header), and empty entries and duplicates are ignored.
 */
export function parseAllowedOrigins(value: string | undefined): string[] {
  if (!value) return [];

  const origins = value
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter((origin) => origin.length > 0);

  return [...new Set(origins)];
}

/** The `origin` option for app.enableCors: the base origins plus the ones from ALLOWED_ORIGINS. */
export function buildCorsOrigins(env: Record<string, string | undefined> = process.env): (string | RegExp)[] {
  return [...BASE_CORS_ORIGINS, ...parseAllowedOrigins(env.ALLOWED_ORIGINS)];
}
