import { hmac } from '@noble/hashes/hmac.js';
import { sha256, sha512 } from '@noble/hashes/sha2.js';

/** node:crypto as the till uses it. Random bytes come from the browser's own generator. */
const HASHES = { sha256, sha512 };
type Encoding = 'hex' | 'base64';
const bytesOf = (data: string | Uint8Array) => (typeof data === 'string' ? new TextEncoder().encode(data) : data);

export function randomBytes(size: number): Buffer {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(size)));
}
export const randomUUID = (): string => crypto.randomUUID();
export function randomInt(min: number, max: number): number {
  const range = max - min;
  const limit = Math.floor(0x1_0000_0000 / range) * range; // no bias towards small numbers
  for (;;) {
    const n = crypto.getRandomValues(new Uint32Array(1))[0]!;
    if (n < limit) return min + (n % range);
  }
}
export function createHash(name: keyof typeof HASHES) {
  const h = HASHES[name].create();
  const self = {
    update(data: string | Uint8Array) {
      h.update(bytesOf(data));
      return self;
    },
    digest: (encoding: Encoding) => Buffer.from(h.digest()).toString(encoding),
  };
  return self;
}
export function createHmac(name: keyof typeof HASHES, key: Uint8Array) {
  const h = hmac.create(HASHES[name], key);
  const self = {
    update(data: string | Uint8Array) {
      h.update(bytesOf(data));
      return self;
    },
    digest: (encoding: Encoding) => Buffer.from(h.digest()).toString(encoding),
  };
  return self;
}
export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) throw new RangeError('Input buffers must have the same byte length');
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}
