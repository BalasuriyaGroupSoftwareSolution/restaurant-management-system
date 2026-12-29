import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/**
 * Rate limit per caller, not per IP address.
 *
 * All the tills in one restaurant share the shop's internet connection, so an
 * IP limit would let one busy till block the others. This guard counts a
 * paired till by its terminal id and a signed-in person by their user id, and
 * falls back to the IP address only for anonymous calls.
 *
 * Put it AFTER DeviceAuthGuard in the same @UseGuards() list, so the terminal
 * is known when the count is taken: `@UseGuards(DeviceAuthGuard, ActorThrottlerGuard)`.
 * Limits come from @Throttle() on the route, using the RATE_LIMITS below.
 */
@Injectable()
export class ActorThrottlerGuard extends ThrottlerGuard {
  protected override async getTracker(req: Record<string, any>): Promise<string> {
    const terminalId: unknown = req.terminal?.id;
    if (typeof terminalId === 'string' && terminalId) return `terminal:${terminalId}`;
    const userId: unknown = req.user?.id ?? req.user?.sub;
    if (typeof userId === 'string' && userId) return `user:${userId}`;
    return super.getTracker(req);
  }
}

const MINUTE = 60_000;

/**
 * Requests allowed per caller per minute. Generous on purpose: a till pushes
 * its outbox every few seconds and catches up quickly after being offline, and
 * a limit that stops a till in the middle of service is worse than no limit.
 * They stop runaway loops and code guessing, not normal use.
 */
export const RATE_LIMITS = {
  /** Till menu pull and outbox push (a catch-up after a long outage pages through quickly). */
  tillSync: { default: { limit: 300, ttl: MINUTE } },
  /** Till reads of customers, promotions and state. */
  tillRead: { default: { limit: 120, ttl: MINUTE } },
  /** PIN attempts on one paired till. */
  pinSignIn: { default: { limit: 12, ttl: MINUTE } },
  /** Till writes of customers. */
  tillWrite: { default: { limit: 60, ttl: MINUTE } },
  /** A person looking up one customer by phone (stops number guessing). */
  lookup: { default: { limit: 60, ttl: MINUTE } },
} as const;
