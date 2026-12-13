/**
 * Voucher codes.
 *
 * A code is an optional campaign prefix (not secret, e.g. NY27) and a body of
 * 12 random characters plus 1 check character. The alphabet has 31 characters:
 * no 0/O, 1/I/L, so a code read out over the phone is not mistaken. 31^12 is
 * about 7.9 x 10^17 (59 bits), so codes cannot be guessed, and they are never
 * sequential.
 *
 * Canonical form (stored, compared): `PREFIX-BODY` or `BODY`, capitals, no
 * spaces, e.g. `NY27-K7QM3XRT9PWAC`. Shown to people in groups of four:
 * `NY27-K7QM-3XRT-9PWA-C`. Either form, in any case, with or without spaces or
 * dashes, parses to the same canonical code.
 */

export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const N = CODE_ALPHABET.length; // 31, a prime: the check character catches every single wrong character and every swap of two neighbours.
export const CODE_RANDOM_LENGTH = 12;
export const CODE_BODY_LENGTH = CODE_RANDOM_LENGTH + 1;
/** What a QR code holds: this, then the code. Only identifies the voucher; the till still looks it up. */
export const QR_PREFIX = 'DFV1:';
const PREFIX_RE = /^[A-Z0-9]{2,8}$/;

/** Fills `bytes` with secure random bytes. Defaults to Web Crypto (Node 22, Electron, browsers). */
export type RandomBytes = (bytes: Uint8Array) => void;
const secureRandom: RandomBytes = (bytes) => {
  (globalThis as unknown as { crypto: { getRandomValues(b: Uint8Array): Uint8Array } }).crypto.getRandomValues(bytes);
};

function valueOf(ch: string): number {
  return CODE_ALPHABET.indexOf(ch);
}

/** Check character for a body of random characters. */
export function checkCharacter(random: string): string {
  let sum = 0;
  for (let i = 0; i < random.length; i++) {
    const v = valueOf(random[i]!);
    if (v < 0) throw new Error(`Not a voucher code character: ${random[i]}`);
    sum += (i + 2) * v;
  }
  return CODE_ALPHABET[(N - (sum % N)) % N]!;
}

/** Makes one code. Uniform: random bytes of 248 or more are thrown away (248 = 8 x 31). */
export function generateCode(prefix?: string | null, random: RandomBytes = secureRandom): string {
  const p = normalisePrefix(prefix);
  let body = '';
  const buf = new Uint8Array(32);
  while (body.length < CODE_RANDOM_LENGTH) {
    random(buf);
    for (const b of buf) {
      if (b >= 248) continue;
      body += CODE_ALPHABET[b % N];
      if (body.length === CODE_RANDOM_LENGTH) break;
    }
  }
  body += checkCharacter(body);
  return p ? `${p}-${body}` : body;
}

/**
 * Makes `count` different codes. `taken` says whether a code already exists
 * (the database still has the final say with its unique index).
 */
export function generateCodes(count: number, prefix?: string | null, taken: (code: string) => boolean = () => false, random: RandomBytes = secureRandom): string[] {
  if (!Number.isInteger(count) || count < 1) throw new Error('Count must be a whole number of 1 or more');
  const out = new Set<string>();
  let tries = 0;
  while (out.size < count) {
    if (++tries > count * 10 + 100) throw new Error('Could not make enough different codes');
    const c = generateCode(prefix, random);
    if (!out.has(c) && !taken(c)) out.add(c);
  }
  return [...out];
}

export function normalisePrefix(prefix?: string | null): string | null {
  const p = prefix?.trim().toUpperCase() || null;
  if (p !== null && !PREFIX_RE.test(p)) throw new Error('Code start must be 2 to 8 capital letters or digits');
  return p;
}

export type ParsedCode =
  | { ok: true; code: string; prefix: string | null; body: string }
  | { ok: false; reason: 'EMPTY' | 'TOO_SHORT' | 'BAD_CHARACTER' | 'BAD_CHECK'; message: string };

/**
 * Reads what the cashier typed or scanned: a code in any case, with or
 * without spaces and dashes, or a QR payload. Catches typing mistakes before
 * any lookup, so a mistyped code never counts as a wrong guess.
 */
export function parseCode(input: string): ParsedCode {
  let s = (input ?? '').trim().toUpperCase();
  if (s.startsWith(QR_PREFIX)) s = s.slice(QR_PREFIX.length);
  const parts = s.split(/[\s-]+/).filter(Boolean);
  const joined = parts.join('');
  if (!joined) return { ok: false, reason: 'EMPTY', message: 'Type or scan a voucher code' };
  if (joined.length < CODE_BODY_LENGTH) return { ok: false, reason: 'TOO_SHORT', message: 'This code is too short. Check it and try again.' };
  const body = joined.slice(-CODE_BODY_LENGTH);
  const prefix = joined.slice(0, -CODE_BODY_LENGTH) || null;
  if ([...body].some((ch) => valueOf(ch) < 0) || (prefix !== null && !PREFIX_RE.test(prefix))) {
    return { ok: false, reason: 'BAD_CHARACTER', message: 'This is not a voucher code. Check it and try again.' };
  }
  if (checkCharacter(body.slice(0, -1)) !== body.slice(-1)) {
    return { ok: false, reason: 'BAD_CHECK', message: 'This code has a typing mistake. Check it and try again.' };
  }
  return { ok: true, code: prefix ? `${prefix}-${body}` : body, prefix, body };
}

/** For people: groups of four, e.g. NY27-K7QM-3XRT-9PWA-C. */
export function formatCode(code: string): string {
  const parsed = parseCode(code);
  if (!parsed.ok) return code;
  const groups = parsed.body.match(/.{1,4}/g) ?? [];
  return [parsed.prefix, ...groups].filter(Boolean).join('-');
}

/** What to put in a QR code or barcode (Code 128). */
export function qrPayload(code: string): string {
  return `${QR_PREFIX}${code}`;
}
