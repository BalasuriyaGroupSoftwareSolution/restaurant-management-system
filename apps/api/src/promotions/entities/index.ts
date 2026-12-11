import { PromotionEntity } from './promotion.entity.js';
import { PromotionRedemptionEntity } from './promotion-redemption.entity.js';
import { PromotionRevisionEntity } from './promotion-revision.entity.js';
import { CouponEntity } from './coupon.entity.js';

export { PromotionEntity, PromotionRedemptionEntity, PromotionRevisionEntity, CouponEntity };
export const PROMOTION_ENTITIES = [PromotionEntity, PromotionRevisionEntity, PromotionRedemptionEntity, CouponEntity];
