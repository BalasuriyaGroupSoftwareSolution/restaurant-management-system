import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import bcrypt from 'bcryptjs';
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { ENV_KEYS } from '../config/env.keys.js';

const DEFAULT_PASSWORD_LENGTH = 12;
const BCRYPT_SALT_ROUNDS = 12;

@Injectable()
export class CryptoService {
  constructor(private readonly configService: ConfigService) {}

  async hash(plainText: string): Promise<string> {
    const salt = await bcrypt.genSalt(BCRYPT_SALT_ROUNDS);
    return bcrypt.hash(plainText, salt);
  }

  async compare(plainText: string, hash: string): Promise<boolean> {
    return bcrypt.compare(plainText, hash);
  }

  hashToken(token: string): string {
    const secret = this.configService.getOrThrow<string>(ENV_KEYS.SHA_SECRET);
    return createHmac('sha256', secret).update(token).digest('hex');
  }

  compareTokenHash(token: string, hash: string): boolean {
    const computed = Buffer.from(this.hashToken(token), 'hex');
    const stored = Buffer.from(hash, 'hex');

    if (computed.length !== stored.length) {
      return false;
    }

    return timingSafeEqual(computed, stored);
  }

  generatePassword(length = DEFAULT_PASSWORD_LENGTH): string {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    const bytes = randomBytes(length);
    let result = '';
    for (let i = 0; i < length; i++) {
      result += chars[bytes[i] % chars.length];
    }
    return result;
  }

  generateUuid(): string {
    return randomUUID();
  }

  encodeBase64Url<T>(data: T): string {
    const serialized = typeof data === 'string' ? data : JSON.stringify(data);
    return Buffer.from(serialized, 'utf8').toString('base64url');
  }

  decodeBase64Url<T = unknown>(encoded?: string): T | null {
    if (!encoded || typeof encoded !== 'string') {
      return null;
    }
    try {
      const raw = Buffer.from(encoded, 'base64url').toString('utf8');
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }
}
