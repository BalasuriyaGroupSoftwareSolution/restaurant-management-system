export interface Membership {
  tenant: { id: string; name: string; currencyCode: string };
  role: string;
  branchId: string | null;
}

export interface Branch {
  id: string;
  name: string;
  code: string;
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
