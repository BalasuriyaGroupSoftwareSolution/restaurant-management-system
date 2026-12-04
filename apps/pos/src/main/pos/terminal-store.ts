import type { TerminalPairingResult } from '@dineflow/shared-types';
import { getMeta, setMeta, type PosDatabase } from '../db/database.js';
import type { KeyStore } from '../secrets.js';
import type { DeviceCredentials } from '../cloud/cloud-client.js';

export interface StoredTerminal {
  terminalId: string;
  tenantId: string;
  branchId: string;
  terminalCode: string;
  apiUrl: string;
}

const DEVICE_SECRET = 'device-secret';

/** Who this till is. The device secret lives only in the KeyStore (DPAPI), never in the database. */
export class TerminalStore {
  constructor(
    private readonly db: PosDatabase,
    private readonly keys: KeyStore,
  ) {}

  get(): StoredTerminal | null {
    const raw = getMeta(this.db, 'terminal');
    return raw ? (JSON.parse(raw) as StoredTerminal) : null;
  }

  credentials(): DeviceCredentials | null {
    const terminal = this.get();
    const deviceSecret = this.keys.get(DEVICE_SECRET);
    if (!terminal || !deviceSecret) return null;
    return { apiUrl: terminal.apiUrl, terminalId: terminal.terminalId, deviceSecret };
  }

  save(apiUrl: string, result: TerminalPairingResult): void {
    this.keys.set(DEVICE_SECRET, result.deviceSecret);
    const terminal: StoredTerminal = {
      terminalId: result.terminalId,
      tenantId: result.tenantId,
      branchId: result.branchId,
      terminalCode: result.terminalCode,
      apiUrl,
    };
    setMeta(this.db, 'terminal', JSON.stringify(terminal));
    setMeta(this.db, 'revoked', null);
  }

  /**
   * The cloud refused this till (disabled or lost). Forget the secret so it
   * can never be used again, but keep the database: orders not yet sent
   * must not be lost (they are recovered in Stage 7).
   */
  markRevoked(): void {
    this.keys.delete(DEVICE_SECRET);
    setMeta(this.db, 'revoked', new Date().toISOString());
  }

  isRevoked(): boolean {
    return getMeta(this.db, 'revoked') !== null;
  }
}
