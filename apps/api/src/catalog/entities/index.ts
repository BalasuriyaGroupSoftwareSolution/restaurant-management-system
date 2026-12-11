export { MenuCategoryEntity } from './menu-category.entity.js';
export { ProductEntity } from './product.entity.js';
export { ProductVariantEntity } from './product-variant.entity.js';
export { ModifierGroupEntity } from './modifier-group.entity.js';
export { ModifierEntity } from './modifier.entity.js';
export { ProductModifierGroupEntity } from './product-modifier-group.entity.js';
export { BranchProductEntity, PRODUCT_ITSELF } from './branch-product.entity.js';
export { PriceChangeEntity } from './price-change.entity.js';
export { MenuOptionPresetEntity, OptionPresetKind } from './menu-option-preset.entity.js';

import { MenuCategoryEntity } from './menu-category.entity.js';
import { ProductEntity } from './product.entity.js';
import { ProductVariantEntity } from './product-variant.entity.js';
import { ModifierGroupEntity } from './modifier-group.entity.js';
import { ModifierEntity } from './modifier.entity.js';
import { ProductModifierGroupEntity } from './product-modifier-group.entity.js';
import { BranchProductEntity } from './branch-product.entity.js';
import { PriceChangeEntity } from './price-change.entity.js';
import { MenuOptionPresetEntity } from './menu-option-preset.entity.js';

export const CATALOG_ENTITIES = [
  MenuCategoryEntity,
  ProductEntity,
  ProductVariantEntity,
  ModifierGroupEntity,
  ModifierEntity,
  ProductModifierGroupEntity,
  BranchProductEntity,
  PriceChangeEntity,
  MenuOptionPresetEntity,
];
