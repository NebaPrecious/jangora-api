import { BASE_CORS_ORIGINS, buildCorsOrigins, parseAllowedOrigins } from './cors';

describe('CORS origins', () => {
  it('returns no extra origins when ALLOWED_ORIGINS is unset or blank', () => {
    expect(parseAllowedOrigins(undefined)).toEqual([]);
    expect(parseAllowedOrigins('')).toEqual([]);
    expect(parseAllowedOrigins(' , ,')).toEqual([]);
  });

  it('splits on commas, trims, drops trailing slashes and duplicates', () => {
    expect(parseAllowedOrigins(' https://jangora.app , https://www.jangora.app/,https://jangora.app ')).toEqual([
      'https://jangora.app',
      'https://www.jangora.app',
    ]);
  });

  it('keeps the localhost pattern and native shells, then adds the listed origins', () => {
    const origins = buildCorsOrigins({ ALLOWED_ORIGINS: 'https://jangora.app' });

    expect(origins.slice(0, BASE_CORS_ORIGINS.length)).toEqual(BASE_CORS_ORIGINS);
    expect(origins).toContain('capacitor://localhost');
    expect(origins).toContain('ionic://localhost');
    expect(origins).toContain('https://jangora.app');
  });

  it('still allows any local dev server port', () => {
    const pattern = buildCorsOrigins({}).find((origin): origin is RegExp => origin instanceof RegExp)!;

    expect(pattern.test('http://localhost:8100')).toBe(true);
    expect(pattern.test('http://127.0.0.1:4201')).toBe(true);
    expect(pattern.test('https://jangora.app')).toBe(false);
    expect(pattern.test('http://localhost.evil.com')).toBe(false);
  });
});
