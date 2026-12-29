/**
 * Turns FIREBASE_PRIVATE_KEY into the PEM text firebase-admin expects. Hosting dashboards store the key
 * on one line with literal "\n" sequences, and pasting it may keep the surrounding quotes from the
 * service-account JSON; both are undone here. A key that already has real line breaks is unchanged.
 */
export function normalizeFirebasePrivateKey(raw: string): string {
  let key = raw.trim();

  if (key.length >= 2 && ((key.startsWith('"') && key.endsWith('"')) || (key.startsWith("'") && key.endsWith("'")))) {
    key = key.slice(1, -1);
  }

  return key.replace(/\\r\\n|\\n/g, '\n').replace(/\r\n/g, '\n');
}
