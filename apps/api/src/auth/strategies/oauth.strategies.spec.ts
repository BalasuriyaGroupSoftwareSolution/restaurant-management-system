import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GoogleStrategy } from './google.strategy.js';
import { FacebookStrategy } from './facebook.strategy.js';
import { GitHubStrategy } from './github.strategy.js';
import type { Profile as GoogleProfile } from 'passport-google-oauth20';
import type { Profile as FacebookProfile } from 'passport-facebook';
import type { Profile as GitHubProfile } from 'passport-github';

describe('OAuth Strategies', () => {
  let mockConfigService: {
    getOrThrow: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    mockConfigService = {
      getOrThrow: vi.fn((key: string) => {
        if (key === 'OAUTH_CALLBACK_BASE_URL') return 'http://localhost:4010';
        return 'test-val';
      }),
    };
  });

  describe('GoogleStrategy', () => {
    it('should validate profile and extract user details', () => {
      const strategy = new GoogleStrategy(
        mockConfigService as unknown as ConfigService,
      );

      const mockProfile = {
        id: 'google-12345',
        displayName: 'John Doe',
        emails: [{ value: 'john@balasuriya-software.com', verified: 'true' }],
        name: { givenName: 'John', familyName: 'Doe' },
      } as unknown as GoogleProfile;

      const done = vi.fn();
      strategy.validate('access', 'refresh', mockProfile, done);

      expect(done).toHaveBeenCalledWith(null, {
        email: 'john@balasuriya-software.com',
        givenName: 'John',
        familyName: 'Doe',
        googleId: 'google-12345',
      });
    });

    it('should fail validation if email is missing', () => {
      const strategy = new GoogleStrategy(
        mockConfigService as unknown as ConfigService,
      );

      const mockProfile = {
        id: 'google-12345',
        emails: [],
      } as unknown as GoogleProfile;

      const done = vi.fn();
      strategy.validate('access', 'refresh', mockProfile, done);

      expect(done).toHaveBeenCalledWith(expect.any(BadRequestException), false);
    });
  });

  describe('FacebookStrategy', () => {
    it('should validate profile and extract user details', () => {
      const strategy = new FacebookStrategy(
        mockConfigService as unknown as ConfigService,
      );

      const mockProfile = {
        id: 'fb-998877',
        displayName: 'Jane Doe',
        emails: [{ value: 'jane@balasuriya-software.com' }],
        name: { givenName: 'Jane', familyName: 'Doe' },
      } as unknown as FacebookProfile;

      const done = vi.fn();
      strategy.validate('access', 'refresh', mockProfile, done);

      expect(done).toHaveBeenCalledWith(null, {
        email: 'jane@balasuriya-software.com',
        givenName: 'Jane',
        familyName: 'Doe',
        facebookId: 'fb-998877',
      });
    });
  });

  describe('GitHubStrategy', () => {
    it('should validate profile and extract user details', () => {
      const strategy = new GitHubStrategy(
        mockConfigService as unknown as ConfigService,
      );

      const mockProfile = {
        id: 'gh-443322',
        username: 'octocat',
        displayName: 'Mona Lisa Octocat',
        emails: [{ value: 'mona@github.com' }],
      } as unknown as GitHubProfile;

      const done = vi.fn();
      strategy.validate('access', 'refresh', mockProfile, done);

      expect(done).toHaveBeenCalledWith(null, {
        email: 'mona@github.com',
        firstName: 'Mona',
        lastName: 'Lisa Octocat',
        githubId: 'gh-443322',
      });
    });
  });
});
