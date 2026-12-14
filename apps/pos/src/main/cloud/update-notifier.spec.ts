import { describe, expect, it } from 'vitest';
import type { PosUpdateState } from '../../shared/ipc-contract.js';
import { UpdateNotifier } from './update-notifier.js';

const base: PosUpdateState = {
  status: 'IDLE',
  availableVersion: null,
  releaseNotes: null,
  mandatory: false,
  downloadedFile: null,
  checkedAt: null,
  error: null,
  waitingFor: null,
  postponedUntil: null,
  canPostponeUntil: null,
  failedAttempts: 0,
};

describe('update notifier', () => {
  it('pops up once per downloaded version, never while checking or downloading', () => {
    const n = new UpdateNotifier();
    expect(n.next(base)).toBeNull();
    expect(n.next({ ...base, status: 'DOWNLOADING', availableVersion: '0.3.0' })).toBeNull();
    const first = n.next({ ...base, status: 'READY', availableVersion: '0.3.0' });
    expect(first?.title).toBe('DineFlow POS v0.3.0 is ready');
    expect(first?.body).toMatch(/postpone/);
    expect(n.next({ ...base, status: 'READY', availableVersion: '0.3.0' })).toBeNull();
    const required = n.next({ ...base, status: 'READY', availableVersion: '0.3.1', mandatory: true });
    expect(required?.title).toBe('DineFlow POS v0.3.1 is ready (required)');
    expect(required?.body).not.toMatch(/postpone/);
  });
});
