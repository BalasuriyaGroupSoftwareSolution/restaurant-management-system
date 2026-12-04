import { TaxPackRegistry } from '@dineflow/tax-core';
import { SRI_LANKA_PACK } from '@dineflow/tax-country-lk';

/** Country tax packs built into this version of the POS. Must match the cloud's (checked on every menu pull). */
export const POS_TAX_PACKS = new TaxPackRegistry().register(SRI_LANKA_PACK);
