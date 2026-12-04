import { BadRequestException } from '@nestjs/common';
import { NullBytePipe } from './null-byte.pipe.js';

describe('NullBytePipe', () => {
  let pipe: NullBytePipe;

  beforeEach(() => {
    pipe = new NullBytePipe();
  });

  it('should allow valid clean strings', () => {
    const input = 'hello world';
    expect(pipe.transform(input)).toBe(input);
  });

  it('should throw BadRequestException when string contains null byte', () => {
    expect(() => pipe.transform('hello\0world')).toThrow(BadRequestException);
  });

  it('should recursively detect null byte inside nested object', () => {
    const payload = {
      user: {
        profile: {
          bio: 'malicious\0string',
        },
      },
    };
    expect(() => pipe.transform(payload)).toThrow(BadRequestException);
  });

  it('should recursively detect null byte inside array', () => {
    const payload = ['valid', 'safe', 'bad\0item'];
    expect(() => pipe.transform(payload)).toThrow(BadRequestException);
  });

  it('should allow numbers, booleans, and null/undefined values', () => {
    expect(pipe.transform(123)).toBe(123);
    expect(pipe.transform(true)).toBe(true);
    expect(pipe.transform(null)).toBeNull();
    expect(pipe.transform(undefined)).toBeUndefined();
  });
});
