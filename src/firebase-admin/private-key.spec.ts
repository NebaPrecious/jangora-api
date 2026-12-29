import { normalizeFirebasePrivateKey } from './private-key';

const PEM = '-----BEGIN PRIVATE KEY-----\nABC\nDEF\n-----END PRIVATE KEY-----\n';

describe('normalizeFirebasePrivateKey', () => {
  it('turns literal \\n sequences (one-line dashboard value) into line breaks', () => {
    expect(normalizeFirebasePrivateKey('-----BEGIN PRIVATE KEY-----\\nABC\\nDEF\\n-----END PRIVATE KEY-----\\n')).toBe(PEM);
  });

  it('strips quotes kept from the service-account JSON', () => {
    expect(normalizeFirebasePrivateKey('"-----BEGIN PRIVATE KEY-----\\nABC\\nDEF\\n-----END PRIVATE KEY-----\\n"')).toBe(PEM);
  });

  it('leaves a key with real line breaks unchanged', () => {
    expect(normalizeFirebasePrivateKey(PEM.trimEnd())).toBe(PEM.trimEnd());
  });

  it('handles Windows line breaks', () => {
    expect(normalizeFirebasePrivateKey('-----BEGIN PRIVATE KEY-----\r\nABC\r\nDEF\r\n-----END PRIVATE KEY-----')).toBe(PEM.trimEnd());
  });
});
