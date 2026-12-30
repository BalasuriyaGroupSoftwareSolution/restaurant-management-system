import bcrypt from 'bcryptjs/original';
import { openPin } from '../pin-vault';

/** PIN hashes are kept sealed on a tablet (pin-vault.ts), so they are opened just before the check. */
export default {
  ...bcrypt,
  compare: async (pin: string, stored: string): Promise<boolean> => bcrypt.compare(pin, await openPin(stored)),
};
