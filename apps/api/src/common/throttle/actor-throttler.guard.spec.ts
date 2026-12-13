import { describe, expect, it } from 'vitest';
import { Reflector } from '@nestjs/core';
import type { ThrottlerStorage } from '@nestjs/throttler';
import { ActorThrottlerGuard, RATE_LIMITS } from './actor-throttler.guard.js';

class TestGuard extends ActorThrottlerGuard {
  tracker(req: Record<string, unknown>) {
    return this.getTracker(req);
  }
}

const guard = new TestGuard([{ ttl: 60_000, limit: 10 }], {} as ThrottlerStorage, new Reflector());

describe('ActorThrottlerGuard', () => {
  it('counts a paired till by its terminal, so tills behind one shop IP do not share a limit', async () => {
    expect(await guard.tracker({ ip: '203.0.113.5', terminal: { id: 'term-a' } })).toBe('terminal:term-a');
    expect(await guard.tracker({ ip: '203.0.113.5', terminal: { id: 'term-b' } })).toBe('terminal:term-b');
  });

  it('counts a signed-in person by their user id', async () => {
    expect(await guard.tracker({ ip: '203.0.113.5', user: { id: 'u1' } })).toBe('user:u1');
    expect(await guard.tracker({ ip: '203.0.113.5', user: { sub: 'u2' } })).toBe('user:u2');
  });

  it('prefers the terminal over a user', async () => {
    expect(await guard.tracker({ terminal: { id: 't' }, user: { id: 'u' } })).toBe('terminal:t');
  });

  it('falls back to the IP address for anonymous calls', async () => {
    expect(await guard.tracker({ ip: '198.51.100.7' })).toBe('198.51.100.7');
  });

  it('keeps till sync limits generous enough for an outbox catch-up', () => {
    expect(RATE_LIMITS.tillSync.default.limit).toBeGreaterThanOrEqual(300);
    expect(RATE_LIMITS.lookup.default.limit).toBeLessThanOrEqual(60);
  });
});
