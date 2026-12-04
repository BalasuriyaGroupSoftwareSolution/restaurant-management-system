import { Test, type TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { CryptoService } from './crypto.service.js';

describe('CryptoService', () => {
  let service: CryptoService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CryptoService,
        {
          provide: ConfigService,
          useValue: {
            getOrThrow: () => 'test_sha_secret_32_characters_long',
          },
        },
      ],
    }).compile();

    service = module.get<CryptoService>(CryptoService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should generate password of default length 12', () => {
    const password = service.generatePassword();
    expect(password).toHaveLength(12);
    expect(password).toMatch(/^[A-Za-z0-9]{12}$/);
  });

  it('should generate password of custom specified length', () => {
    const password = service.generatePassword(24);
    expect(password).toHaveLength(24);
    expect(password).toMatch(/^[A-Za-z0-9]{24}$/);
  });

  it('should generate valid UUID v4 string', () => {
    const uuid = service.generateUuid();
    expect(uuid).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
  });

  it('should encode and decode objects with Base64URL correctly', () => {
    const payload = { nonce: 'abc-123', origin: 'http://localhost:4000' };
    const encoded = service.encodeBase64Url(payload);
    expect(typeof encoded).toBe('string');
    expect(encoded).not.toContain('+');
    expect(encoded).not.toContain('/');

    const decoded = service.decodeBase64Url<typeof payload>(encoded);
    expect(decoded).toEqual(payload);
  });

  it('should return null when decoding invalid base64url data', () => {
    expect(service.decodeBase64Url('not-valid-json-###')).toBeNull();
    expect(service.decodeBase64Url(undefined)).toBeNull();
  });
});
