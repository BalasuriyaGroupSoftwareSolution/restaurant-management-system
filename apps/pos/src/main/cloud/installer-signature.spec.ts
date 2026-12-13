import { describe, expect, it } from 'vitest';
import { checkInstallerPublisher, type SignatureInfo } from './installer-signature.js';

const OURS = 'CN=Balasuriya Group Software Solutions, O=Balasuriya Group Software Solutions, L=Colombo, C=LK';

function reader(map: Record<string, SignatureInfo | Error>) {
  return async (path: string) => {
    const v = map[path];
    if (!v || v instanceof Error) throw v ?? new Error('missing');
    return v;
  };
}

describe('installer publisher check', () => {
  it('accepts an update signed by the same publisher as the running POS', async () => {
    const read = reader({ pos: { status: 'Valid', subject: OURS }, setup: { status: 'Valid', subject: OURS } });
    expect(await checkInstallerPublisher('setup', 'pos', read)).toBeNull();
  });

  it('refuses an unsigned, tampered or other-publisher update when the POS is signed', async () => {
    const pos = { status: 'Valid', subject: OURS };
    expect(await checkInstallerPublisher('setup', 'pos', reader({ pos, setup: { status: 'NotSigned', subject: null } }))).toMatch(/not validly signed/);
    expect(await checkInstallerPublisher('setup', 'pos', reader({ pos, setup: { status: 'HashMismatch', subject: OURS } }))).toMatch(/HashMismatch/);
    expect(
      await checkInstallerPublisher('setup', 'pos', reader({ pos, setup: { status: 'Valid', subject: 'CN=Someone Else Ltd, C=US' } })),
    ).toMatch(/Someone Else Ltd/);
    expect(await checkInstallerPublisher('setup', 'pos', reader({ pos, setup: new Error('powershell failed') }))).toMatch(/Could not check/);
  });

  it('skips the check (and logs it) while the POS itself is unsigned', async () => {
    const logs: string[] = [];
    const read = reader({ pos: { status: 'NotSigned', subject: null }, setup: { status: 'NotSigned', subject: null } });
    expect(await checkInstallerPublisher('setup', 'pos', read, (m) => logs.push(m))).toBeNull();
    expect(logs[0]).toMatch(/not signed/);
  });
});
