import type { BranchMenu } from '@dineflow/shared-types';

/**
 * The only things the screens (renderer) can ask the main process to do.
 * The renderer has no Node.js, no file system and no network of its own:
 * every request goes through these channels, and the main process checks
 * every argument (see src/main/ipc.ts).
 */
export const IpcChannel = {
  GET_STATE: 'pos:get-state',
  PAIR: 'pos:pair',
  LIST_STAFF: 'pos:list-staff',
  SIGN_IN: 'pos:sign-in',
  SIGN_OUT: 'pos:sign-out',
  CHECK_IN: 'pos:check-in',
  BACKUP_NOW: 'pos:backup-now',
  LIST_BACKUPS: 'pos:list-backups',
  RESTORE_BACKUP: 'pos:restore-backup',
  GET_MENU: 'pos:get-menu',
  PULL_MENU: 'pos:pull-menu',
} as const;
export type IpcChannel = (typeof IpcChannel)[keyof typeof IpcChannel];

/** Why the till may not sell right now. Empty when it may. */
export type SellBlock =
  | 'NOT_PAIRED'
  | 'DEVICE_REVOKED'
  | 'CHECK_IN_OVERDUE'
  | 'RESYNC_AFTER_RESTORE'
  | 'NO_STAFF_DATA'
  | 'MENU_NOT_LOADED'
  | 'TAX_RULES_OUT_OF_DATE';

export interface PosState {
  paired: boolean;
  terminal: { terminalId: string; terminalCode: string; branchId: string; tenantId: string; apiUrl: string } | null;
  lastCheckInAt: string | null;
  menuPulledAt: string | null;
  /** Hours left before the 72-hour rule stops selling. null if never checked in. */
  hoursUntilLock: number | null;
  online: boolean;
  blocks: SellBlock[];
  canSell: boolean;
  session: StaffSession | null;
  appVersion: string;
}

export interface StaffSession {
  staffId: string;
  displayName: string;
  role: string;
  permissions: string[];
  maxDiscountPercent: number;
  signedInAt: string;
}

export interface StaffTile {
  id: string;
  displayName: string;
  role: string;
  hasPin: boolean;
  lockedUntil: string | null;
}

export type SignInResult =
  | { ok: true; session: StaffSession }
  | { ok: false; reason: 'WRONG_PIN'; attemptsLeft: number }
  | { ok: false; reason: 'LOCKED'; lockedUntil: string }
  | { ok: false; reason: 'NO_PIN' | 'UNKNOWN_STAFF' };

export interface BackupInfo {
  file: string;
  createdAt: string;
  bytes: number;
}

export type ActionResult = { ok: true } | { ok: false; message: string };

/** The API exposed on window.dineflow by the preload script. */
export interface DineflowBridge {
  getState(): Promise<PosState>;
  pair(apiUrl: string, pairingCode: string): Promise<ActionResult>;
  listStaff(): Promise<StaffTile[]>;
  signIn(staffId: string, pin: string): Promise<SignInResult>;
  signOut(): Promise<void>;
  checkIn(): Promise<ActionResult>;
  backupNow(): Promise<ActionResult>;
  listBackups(): Promise<BackupInfo[]>;
  restoreBackup(file: string): Promise<ActionResult>;
  getMenu(): Promise<BranchMenu | null>;
  pullMenu(): Promise<ActionResult>;
}
