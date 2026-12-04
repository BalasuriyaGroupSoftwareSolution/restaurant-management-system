import { describe, it, expect, beforeEach } from 'vitest';
import type { ExecutionContext } from '@nestjs/common';
import { EnrichContextGuard } from './enrich-context.guard.js';
import { requestContext } from './request-context.js';

describe('EnrichContextGuard', () => {
  let guard: EnrichContextGuard;

  beforeEach(() => {
    guard = new EnrichContextGuard();
  });

  const createMockContext = (user?: Record<string, unknown>): ExecutionContext =>
    ({
      switchToHttp: () => ({
        getRequest: () => ({ user }),
      }),
    }) as unknown as ExecutionContext;

  it('should return true and enrich store with user.id when user is authenticated', () => {
    const store = { requestId: 'test-req-id' };

    requestContext.run(store, () => {
      const context = createMockContext({ id: 'user-123' });
      const result = guard.canActivate(context);

      expect(result).toBe(true);
      expect(store).toHaveProperty('userId', 'user-123');
    });
  });

  it('should return true and enrich store with user.sub when user.id is missing', () => {
    const store = { requestId: 'test-req-id' };

    requestContext.run(store, () => {
      const context = createMockContext({ sub: 'user-sub-456' });
      const result = guard.canActivate(context);

      expect(result).toBe(true);
      expect(store).toHaveProperty('userId', 'user-sub-456');
    });
  });

  it('should return true and not throw when req.user is undefined', () => {
    const store = { requestId: 'test-req-id' };

    requestContext.run(store, () => {
      const context = createMockContext(undefined);
      const result = guard.canActivate(context);

      expect(result).toBe(true);
      expect(store).not.toHaveProperty('userId');
    });
  });

  it('should return true when getContext() is undefined', () => {
    const context = createMockContext({ id: 'user-123' });
    const result = guard.canActivate(context);

    expect(result).toBe(true);
  });
});

