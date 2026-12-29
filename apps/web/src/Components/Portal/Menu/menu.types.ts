import type { OrderChannel } from '@dineflow/shared-types';

export interface Membership {
  tenant: { id: string; name: string; currencyCode: string };
  role: string;
  branchId: string | null;
}

export interface Branch {
  id: string;
  name: string;
  code: string;
  /** 1000 = 10%; 0 = none. */
  serviceChargeBp: number;
  serviceChargeChannels: OrderChannel[];
}

export interface Category {
  id: string;
  name: string;
  sortOrder: number;
}

export interface Variant {
  id: string;
  name: string;
  priceMinor: number;
  /** Its value in the product's option rows, e.g. "Chicken" and "Full". null = a plain size. */
  option1: string | null;
  option2: string | null;
}

export interface Product {
  id: string;
  categoryId: string;
  name: string;
  taxCategory: string;
  priceMode: 'INCLUSIVE' | 'EXCLUSIVE';
  unitCode: string;
  priceMinor: number;
  sku: string | null;
  /** The item's photo on the API (/menu-images/...), or null. See menu-photo.tsx. */
  imagePath: string | null;
  /** Titles of the option rows on the till, e.g. "Type" and "Portion". null = none. */
  option1Name: string | null;
  option2Name: string | null;
  variants: Variant[];
}

export interface BranchOverride {
  productId: string;
  variantKey: string;
  priceMinor: number | null;
  available: boolean;
}

export interface TaxPack {
  countryCode: string;
  currencyDecimals: number;
  categories: { category: string; label: string }[];
  units: { code: string; label: string }[];
}
