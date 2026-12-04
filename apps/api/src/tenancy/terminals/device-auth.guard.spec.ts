import { parseDeviceAuthorization } from './device-auth.guard.js';
import { generatePairingCode } from './terminal.service.js';

describe('parseDeviceAuthorization', () => {
  it('reads "Device <terminalId>.<secret>"', () => {
    expect(parseDeviceAuthorization('Device abc123.s3cr.et')).toEqual({
      terminalId: 'abc123',
      secret: 's3cr.et',
    });
  });

  it('rejects other schemes and malformed values', () => {
    expect(parseDeviceAuthorization(undefined)).toBeNull();
    expect(parseDeviceAuthorization('Bearer abc.def')).toBeNull();
    expect(parseDeviceAuthorization('Device abc')).toBeNull();
    expect(parseDeviceAuthorization('Device .secret')).toBeNull();
    expect(parseDeviceAuthorization('Device abc.')).toBeNull();
  });
});

describe('generatePairingCode', () => {
  it('makes 8 characters with no look-alike letters or digits', () => {
    for (let i = 0; i < 200; i++) {
      expect(generatePairingCode()).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
    }
  });
});
