import type { IpcMain, IpcMainInvokeEvent } from 'electron';
import { IpcChannel } from '../shared/ipc-contract.js';
import { isTrustedSender } from './security.js';
import type { PosService } from './pos/pos-service.js';

function text(value: unknown, max: number): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > max) throw new Error('Invalid input');
  return value;
}

/**
 * Registers every channel the screens may call. Each handler checks who is
 * calling and what it was given; nothing is passed to the database or the
 * file system without that check.
 */
export function registerIpc(ipcMain: IpcMain, pos: () => PosService, appUrl: () => string): void {
  const handle = (channel: IpcChannel, handler: (...args: unknown[]) => unknown) => {
    ipcMain.handle(channel, (event: IpcMainInvokeEvent, ...args: unknown[]) => {
      const frame = event.senderFrame;
      if (!frame || !isTrustedSender(frame.url, frame.parent === null, appUrl())) {
        throw new Error('Refused: request did not come from the POS window');
      }
      return handler(...args);
    });
  };

  handle(IpcChannel.GET_STATE, () => pos().state());
  handle(IpcChannel.PAIR, (apiUrl, code) => pos().pair(text(apiUrl, 300), text(code, 20)));
  handle(IpcChannel.LIST_STAFF, () => pos().pin.listStaff());
  handle(IpcChannel.SIGN_IN, (staffId, pin) => pos().pin.signIn(text(staffId, 40), text(pin, 8)));
  handle(IpcChannel.SIGN_OUT, () => pos().pin.signOut());
  handle(IpcChannel.CHECK_IN, () => pos().checkIn());
  handle(IpcChannel.GET_MENU, () => pos().menu());
  handle(IpcChannel.PULL_MENU, () => pos().pullMenu());
  handle(IpcChannel.BACKUP_NOW, () => {
    if (!pos().pin.can('settings.manage') && !pos().pin.can('shift.open_close')) {
      return { ok: false, message: 'You do not have permission to make a backup' };
    }
    return pos().backupNow();
  });
  handle(IpcChannel.LIST_BACKUPS, () => pos().listBackups());
  handle(IpcChannel.RESTORE_BACKUP, (file) => {
    if (!pos().pin.can('settings.manage')) {
      return { ok: false, message: 'Only a manager with settings permission can restore a backup' };
    }
    return pos().restore(text(file, 80));
  });
}
