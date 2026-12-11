import type { IssuedCoupon, PromotionDefinition, PromotionFeed } from '@dineflow/promotion-core';
import type { LoyaltyRules } from '@dineflow/shared-types';
import { getMeta, setMeta, type PosDatabase } from '../db/database.js';
import type { CloudClient, DeviceCredentials } from '../cloud/cloud-client.js';

/**
 * Automatic promotions stop when the till has not had a fresh promotion list
 * from the cloud for this long. Sales and manual discounts carry on.
 */
export const PROMOTIONS_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export interface PromotionSnapshot {
  definitions: PromotionDefinition[];
  /** Usage the cloud counted when the list was pulled. */
  cloudUsage: PromotionFeed['usage'];
  /** Issued unique coupon codes, with their uses as the cloud counted them. */
  coupons: Record<string, IssuedCoupon>;
  /** The loyalty programme; null when it is off. */
  loyalty: LoyaltyRules | null;
  pulledAt: string | null;
  /** Why the till applies no promotions now; null when it may. */
  paused: 'STALE' | 'NOT_LOADED' | null;
}

/**
 * The till's copy of the approved promotions. Pulled with the menu; the
 * whole list is replaced in one transaction, so a dropped connection never
 * leaves half a list.
 */
export class PromotionCache {
  constructor(
    private readonly db: PosDatabase,
    private readonly cloud: CloudClient,
  ) {}

  async pull(creds: DeviceCredentials, now: Date): Promise<number> {
    const feed = await this.cloud.promotions(creds);
    this.save(feed, now);
    return feed.promotions.length;
  }

  save(feed: PromotionFeed, now: Date): void {
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM promotion_cache').run();
      const insert = this.db.prepare('INSERT INTO promotion_cache (id, version, data) VALUES (?, ?, ?)');
      for (const p of feed.promotions) insert.run(p.id, p.version, JSON.stringify(p));
      setMeta(this.db, 'promotions_usage', JSON.stringify(feed.usage));
      setMeta(this.db, 'promotions_coupons', JSON.stringify(feed.coupons ?? {}));
      setMeta(this.db, 'loyalty_rules', JSON.stringify(feed.loyalty?.enabled ? feed.loyalty : null));
      setMeta(this.db, 'promotions_pulled_at', now.toISOString());
    })();
  }

  snapshot(now: number): PromotionSnapshot {
    const pulledAt = getMeta(this.db, 'promotions_pulled_at');
    const definitions = (this.db.prepare('SELECT data FROM promotion_cache ORDER BY id').all() as { data: string }[]).map((r) => JSON.parse(r.data) as PromotionDefinition);
    const cloudUsage = JSON.parse(getMeta(this.db, 'promotions_usage') ?? '{}') as PromotionFeed['usage'];
    const paused = !pulledAt ? 'NOT_LOADED' : now - Date.parse(pulledAt) > PROMOTIONS_MAX_AGE_MS ? 'STALE' : null;
    const coupons = JSON.parse(getMeta(this.db, 'promotions_coupons') ?? '{}') as Record<string, IssuedCoupon>;
    const loyalty = JSON.parse(getMeta(this.db, 'loyalty_rules') ?? 'null') as LoyaltyRules | null;
    return { definitions, cloudUsage, coupons, loyalty, pulledAt, paused };
  }
}
