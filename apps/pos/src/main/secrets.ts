import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/**
 * Encrypts small secrets for this Windows user. In the app this is Electron's
 * safeStorage, which uses DPAPI on Windows. Tests use a fake.
 */
export interface Protector {
  isAvailable(): boolean;
  encrypt(plain: string): Buffer;
  decrypt(cipher: Buffer): string;
}

/**
 * Keeps the database key and the device secret on disk, encrypted by the
 * Protector. Refuses to work if encryption is not available, rather than
 * writing a secret in plain text.
 */
export class KeyStore {
  constructor(
    private readonly dir: string,
    private readonly protector: Protector,
  ) {}

  private path(name: string): string {
    return join(this.dir, `${name}.bin`);
  }

  private assertAvailable(): void {
    if (!this.protector.isAvailable()) {
      throw new Error('Windows data protection is not available, so DineFlow POS cannot store its keys safely');
    }
  }

  get(name: string): string | null {
    const file = this.path(name);
    if (!existsSync(file)) return null;
    this.assertAvailable();
    return this.protector.decrypt(readFileSync(file));
  }

  set(name: string, value: string): void {
    this.assertAvailable();
    const file = this.path(name);
    mkdirSync(dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    writeFileSync(tmp, this.protector.encrypt(value), { mode: 0o600 });
    renameSync(tmp, file);
  }

  delete(name: string): void {
    rmSync(this.path(name), { force: true });
  }

  /** The database key, made on first use. */
  databaseKey(): string {
    const existing = this.get('db-key');
    if (existing) return existing;
    const key = randomBytes(32).toString('hex');
    this.set('db-key', key);
    return key;
  }
}
