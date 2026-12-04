import { customAlphabet } from 'nanoid';

const alphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const generateNanoId = customAlphabet(alphabet, 12);

export function generateShortId(): string {
  return generateNanoId();
}
