import { BadRequestException } from '@nestjs/common';

/** Largest photo accepted, after base64 decoding. The app sends a 320x320 JPEG, usually 20-60 KB. */
export const MAX_PROFILE_PHOTO_BYTES = 300 * 1024;

const DATA_URL_PATTERN = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/;

/** Magic bytes, so a file that only claims to be an image is refused. */
const SIGNATURES: Record<string, (bytes: Buffer) => boolean> = {
  jpeg: (bytes) => bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff,
  png: (bytes) => bytes.length > 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  webp: (bytes) =>
    bytes.length > 12 && bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP',
};

/**
 * Checks a profile photo sent as a data URL ("data:image/jpeg;base64,...") and returns it ready to store.
 * Only JPEG, PNG and WebP up to 300 KB are accepted.
 */
export function validateProfilePhoto(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new BadRequestException('Please choose a photo to upload.');
  }

  const dataUrl = value.trim();
  // A rough length check first, so a huge string is never decoded.
  if (dataUrl.length > Math.ceil((MAX_PROFILE_PHOTO_BYTES * 4) / 3) + 64) {
    throw new BadRequestException('That photo is too large. Please choose one under 300 KB.');
  }

  const match = DATA_URL_PATTERN.exec(dataUrl);
  if (!match || match[2].length % 4 !== 0) {
    throw new BadRequestException('Please upload a JPEG, PNG or WebP photo.');
  }

  const bytes = Buffer.from(match[2], 'base64');
  if (bytes.length > MAX_PROFILE_PHOTO_BYTES) {
    throw new BadRequestException('That photo is too large. Please choose one under 300 KB.');
  }

  if (!SIGNATURES[match[1]](bytes)) {
    throw new BadRequestException('That file is not a supported image.');
  }

  return dataUrl;
}
