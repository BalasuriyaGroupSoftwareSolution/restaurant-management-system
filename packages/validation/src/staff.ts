/**
 * Staff PINs are used to log in on a POS, including while it is offline. They
 * are short by design, so the POS also locks out after repeated failures
 * (Stage 4) and the PIN is only ever stored as a slow hash.
 */
export const PIN_PATTERN = /^\d{4,8}$/;

const WEAK_PINS = new Set(['0000', '1111', '1234', '4321', '123456', '000000', '111111', '654321']);

export function isValidPin(pin: string): boolean {
  return PIN_PATTERN.test(pin) && !WEAK_PINS.has(pin);
}
