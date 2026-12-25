import { BadRequestException } from '@nestjs/common';

import { MAX_PROFILE_PHOTO_BYTES, validateProfilePhoto } from './profile-photo';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0x24, 0, 0, 0]), Buffer.from('WEBPVP8 ')]);

const dataUrl = (type: string, bytes: Buffer) => `data:image/${type};base64,${bytes.toString('base64')}`;

describe('validateProfilePhoto', () => {
  it('accepts JPEG, PNG and WebP data URLs as they are', () => {
    expect(validateProfilePhoto(dataUrl('jpeg', JPEG))).toBe(dataUrl('jpeg', JPEG));
    expect(validateProfilePhoto(dataUrl('png', PNG))).toBe(dataUrl('png', PNG));
    expect(validateProfilePhoto(` ${dataUrl('webp', WEBP)} `)).toBe(dataUrl('webp', WEBP));
  });

  it('accepts a photo right at the 300 KB limit and refuses one just over it', () => {
    const atLimit = Buffer.concat([JPEG, Buffer.alloc(MAX_PROFILE_PHOTO_BYTES - JPEG.length)]);
    const overLimit = Buffer.concat([JPEG, Buffer.alloc(MAX_PROFILE_PHOTO_BYTES - JPEG.length + 3)]);

    expect(() => validateProfilePhoto(dataUrl('jpeg', atLimit))).not.toThrow();
    expect(() => validateProfilePhoto(dataUrl('jpeg', overLimit))).toThrow('too large');
  });

  it('refuses other image types, non-images, and links', () => {
    expect(() => validateProfilePhoto(dataUrl('gif', Buffer.from('GIF89a')))).toThrow('JPEG, PNG or WebP');
    expect(() => validateProfilePhoto(`data:image/svg+xml;base64,${Buffer.from('<svg/>').toString('base64')}`)).toThrow(BadRequestException);
    expect(() => validateProfilePhoto('https://example.com/me.jpg')).toThrow(BadRequestException);
    expect(() => validateProfilePhoto('data:image/jpeg;base64,not base64!')).toThrow(BadRequestException);
  });

  it('refuses a file that only claims to be an image', () => {
    expect(() => validateProfilePhoto(dataUrl('jpeg', PNG))).toThrow('not a supported image');
    expect(() => validateProfilePhoto(dataUrl('png', Buffer.from('hello world, not a png')))).toThrow('not a supported image');
  });

  it('asks for a photo when none was sent', () => {
    expect(() => validateProfilePhoto(undefined)).toThrow('Please choose a photo to upload.');
    expect(() => validateProfilePhoto('')).toThrow('Please choose a photo to upload.');
    expect(() => validateProfilePhoto(42)).toThrow('Please choose a photo to upload.');
  });
});
