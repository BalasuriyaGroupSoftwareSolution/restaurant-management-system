import { TokenType } from '../enums/token-type.enum.js';

export interface TokenPayload {
  id: string;
  email: string;
  type: TokenType;
  resetTokenVersion?: number;
  jti?: string;
  sid?: string;
}
