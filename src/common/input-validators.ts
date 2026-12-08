import { BadRequestException, NotFoundException } from '@nestjs/common';

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function validateUuid(id: string, notFoundMessage: string): string {
  if (!UUID_PATTERN.test(id)) {
    throw new NotFoundException(notFoundMessage);
  }

  return id;
}

/** Positive money amount with up to 2 decimals, returned as a fixed 2-decimal string. */
export function validateMoneyAmount(value: unknown, message = 'Please enter a valid positive amount.'): string {
  const amountText = typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : '';

  if (!/^\d+(\.\d{1,2})?$/.test(amountText) || Number(amountText) <= 0) {
    throw new BadRequestException(message);
  }

  return Number(amountText).toFixed(2);
}

export function validateCurrencyCode(value: unknown): string {
  if (typeof value !== 'string' || !/^[A-Za-z]{3}$/.test(value.trim())) {
    throw new BadRequestException('Please choose a valid currency.');
  }

  return value.trim().toUpperCase();
}

export function validateDateValue(value: unknown, message: string): Date {
  if (typeof value !== 'string' && !(value instanceof Date)) {
    throw new BadRequestException(message);
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    throw new BadRequestException(message);
  }

  return date;
}

export function validateOptionalNote(value: unknown, label: string, maxLength = 240): string | null {
  if (value === undefined || value === null) {
    return null;
  }

  if (typeof value !== 'string') {
    throw new BadRequestException(`${label} must be text.`);
  }

  const note = value.trim();

  if (note.length > maxLength) {
    throw new BadRequestException(`${label} must be ${maxLength} characters or fewer.`);
  }

  return note || null;
}

export function validateBooleanValue(value: unknown, message: string): boolean {
  if (typeof value !== 'boolean') {
    throw new BadRequestException(message);
  }

  return value;
}

export function validateEnumValue<T extends string>(value: unknown, allowed: readonly T[], message: string): T {
  if (!allowed.includes(value as T)) {
    throw new BadRequestException(message);
  }

  return value as T;
}

export function validatePageNumber(value: unknown, fallback: number, min: number, max: number): number {
  if (value === undefined || value === null || value === '') {
    return fallback;
  }

  const parsed = Number(value);

  if (!Number.isInteger(parsed) || parsed < min) {
    throw new BadRequestException('Please choose valid pagination values.');
  }

  return Math.min(parsed, max);
}

export function rejectUnknownKeys(body: object | null | undefined, allowed: readonly string[], message: string): void {
  const unsupportedKey = Object.keys(body ?? {}).find((key) => !allowed.includes(key));

  if (unsupportedKey) {
    throw new BadRequestException(message);
  }
}

export function toMoneyNumber(value?: string | number | null): number {
  return Number(Number(value ?? 0).toFixed(2));
}

/** Escapes `\`, `%` and `_` so user text is matched literally inside a Postgres LIKE/ILIKE pattern. */
export function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}
