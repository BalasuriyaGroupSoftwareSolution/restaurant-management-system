import type { Tone } from '../UI/ui';

/** A customer as the back office API returns it (GET /customers/:id). */
export interface Customer {
  id: string;
  code: string;
  name: string;
  phone: string;
  phoneNormalized: string;
  altPhone: string | null;
  email: string | null;
  dateOfBirth: string | null;
  address: string | null;
  notes: string | null;
  status: 'ACTIVE' | 'INACTIVE' | 'ERASED';
  marketingConsent: boolean;
  consentChangedAt: string | null;
  preferredChannel: string | null;
  source: string;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerRow extends Customer {
  orders: number;
  totalSpendMinor: number;
  lastPurchaseAt: string | null;
  /** Group keys, e.g. VIP. */
  segments: string[];
}

/** The conditions of a customer group. Money in minor units. Empty = not used. */
export interface SegmentRule {
  minOrders?: number | null;
  maxOrders?: number | null;
  minSpendMinor?: number | null;
  periodDays?: 30 | 90 | 365 | null;
  minAverageOrderMinor?: number | null;
  lastVisitWithinDays?: number | null;
  noVisitForDays?: number | null;
  minDiscountedShareBp?: number | null;
  productIds?: string[] | null;
}

/** A customer group (GET /customer-segments). */
export interface Segment {
  id: string;
  key: string;
  name: string;
  description: string | null;
  rule: SegmentRule;
  builtIn: boolean;
  active: boolean;
  members: number;
}

export interface Page<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface RankedItem {
  id: string;
  name: string;
  quantity: number;
  orders: number;
}

export interface CustomerStats {
  orders: number;
  totalSpendMinor: number;
  averageOrderMinor: number;
  discountMinor: number;
  discountedOrders: number;
  refundedOrders: number;
  refundedMinor: number;
  firstPurchaseAt: string | null;
  lastPurchaseAt: string | null;
  visitDays: number;
  averageDaysBetweenVisits: number | null;
  favouriteProducts: RankedItem[];
  favouriteCategories: RankedItem[];
  usualHour: number | null;
  usualWeekday: number | null;
}

export interface CustomerOrder {
  id: string;
  receiptNo: string;
  branchName: string;
  status: string;
  channel: string;
  businessDate: string;
  at: string;
  discountMinor: number;
  totalMinor: number;
  countsAsPurchase: boolean;
  items: { name: string; quantity: number; unitPriceMinor: number; discountMinor: number }[];
}

export interface CustomerSummary {
  days: number;
  activeDays: number;
  totalCustomers: number;
  newCustomers: number;
  activeCustomers: number;
  inactiveCustomers: number;
  deactivatedCustomers: number;
  repeatCustomers: number;
  customersWithPurchases: number;
  marketingConsent: number;
  totalPurchases: number;
  totalSpendMinor: number;
  averageSpendPerCustomerMinor: number;
  averageOrderMinor: number;
  retention: { previousPeriodCustomers: number; returned: number; percent: number | null };
  period: { orders: number; knownCustomerOrders: number; salesMinor: number; knownCustomerSalesMinor: number };
}

export const STATUS_TEXT: Record<Customer['status'], string> = { ACTIVE: 'Active', INACTIVE: 'Deactivated', ERASED: 'Erased' };
export const STATUS_TONE: Record<Customer['status'], Tone> = { ACTIVE: 'success', INACTIVE: 'neutral', ERASED: 'danger' };

export const CHANNELS: { id: string; label: string }[] = [
  { id: '', label: 'Not given' },
  { id: 'SMS', label: 'SMS' },
  { id: 'WHATSAPP', label: 'WhatsApp' },
  { id: 'EMAIL', label: 'E-mail' },
  { id: 'PHONE', label: 'Phone call' },
  { id: 'NONE', label: 'Do not contact' },
];

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const hourText = (h: number | null) => (h === null ? '' : `${String(h).padStart(2, '0')}:00 to ${String((h + 1) % 24).padStart(2, '0')}:00`);
